# From the clean paired backend checkout with an isolated migrated test DB:
# MIX_ENV=test mix run /path/to/pmo_frontend/scripts/notification-integration/sandbox.exs
unless Mix.env() == :test and System.get_env("MIX_TEST_PARTITION") == "r64" do
  raise "Use only the disposable RINTO-64 test database (MIX_TEST_PARTITION=r64)"
end

ExUnit.start(timeout: 120_000)
{:ok, _} = Application.ensure_all_started(:ex_machina)
Ecto.Adapters.SQL.Sandbox.mode(RintoPMO.Repo, :manual)

defmodule NotificationBrowserTest do
  use RintoPMOWeb.ConnCase, async: false
  alias RintoPMO.{Notify, Repo}
  alias RintoPMO.Notify.Bot
  alias RintoPMO.EventBus

  alias RintoPMO.EventBus.{
    Delivery,
    InboundWebhooks,
    Instance,
    NotificationRule,
    Receipt,
    Routing,
    Rule,
    Targets
  }

  import Ecto.Query, only: [from: 2]

  defp listen(plug, id) do
    pid =
      start_supervised!(
        Supervisor.child_spec(
          {Bandit, ip: {127, 0, 0, 1}, port: 0, startup_log: false, plug: plug},
          id: id
        )
      )

    {:ok, {_, port}} = ThousandIsland.listener_info(pid)
    "http://127.0.0.1:#{port}"
  end

  defp bot(name) do
    Repo.insert!(%Bot{
      name: name,
      app_id: name,
      secret: "fixture",
      secret_plaintext: true,
      open_id: name,
      brand: "feishu",
      state: "ready",
      binding_version: 1
    })
  end

  defp browser(phase, endpoint, receiver, receipts \\ %{}) do
    {out, status} =
      System.cmd("node", [Path.join(__DIR__, "browser.mjs"), phase, endpoint, receiver],
        cd: Path.expand("../..", __DIR__),
        stderr_to_stdout: true,
        env: [
          {"SANDBOX_ACTOR_TOKEN", RintoPMO.Actors.configured_token()},
          {"SANDBOX_RECEIPTS", Jason.encode!(receipts)}
        ]
      )

    assert status == 0, out

    out
    |> String.split("\n")
    |> Enum.reject(&String.starts_with?(&1, "COPIED "))
    |> Enum.join("\n")
    |> IO.write()

    out
  end

  defp copied(phase, endpoint, receiver) do
    origin_key = :inbound_webhook_origin
    previous_origin = Application.fetch_env(:rinto_pmo_web, origin_key)
    Application.put_env(:rinto_pmo_web, origin_key, endpoint)

    on_exit(fn ->
      case previous_origin do
        {:ok, value} -> Application.put_env(:rinto_pmo_web, origin_key, value)
        :error -> Application.delete_env(:rinto_pmo_web, origin_key)
      end
    end)

    output = browser(phase, endpoint, receiver)
    [_, encoded] = Regex.run(~r/^COPIED (.*)$/m, output)

    for url <- Jason.decode!(encoded) do
      {:ok, id} = Ecto.UUID.cast(Path.basename(url))
      assert url == endpoint <> "/webhooks/" <> id
      url
    end
  end

  defp samples, do: Path.join(__DIR__, "agent-events.json") |> File.read!() |> Jason.decode!()

  @tag :agent_notification
  test "Agent notifications: accepted event survives no rule, success and rejection" do
    config = Application.get_env(:rinto_pmo, Notify, [])
    Application.put_env(:rinto_pmo, Notify, req_options: [plug: {Req.Test, __MODULE__}])
    on_exit(fn -> Application.put_env(:rinto_pmo, Notify, config) end)

    parent = self()
    reject = start_supervised!({Agent, fn -> false end})
    Req.Test.set_req_test_to_shared()

    Req.Test.stub(__MODULE__, fn conn ->
      case conn.request_path do
        "/open-apis/auth/v3/tenant_access_token/internal" ->
          Req.Test.json(conn, %{code: 0, tenant_access_token: "fixture", expire: 3600})

        "/open-apis/im/v1/messages" ->
          {:ok, body, conn} = Plug.Conn.read_body(conn)

          %{
            "receive_id" => "Sandbox Bot",
            "uuid" => uuid,
            "msg_type" => "interactive",
            "content" => content
          } = Jason.decode!(body)

          send(parent, {:bot_post, uuid, Jason.decode!(content)})

          if Agent.get(reject, & &1) do
            conn |> Plug.Conn.put_status(400) |> Req.Test.json(%{code: 230_025})
          else
            Req.Test.json(conn, %{code: 0, data: %{message_id: "sandbox-" <> uuid}})
          end

        "/open-apis/im/v1/messages/sandbox-" <> key ->
          assert conn.method == "PATCH"
          {:ok, body, conn} = Plug.Conn.read_body(conn)
          send(parent, {:bot_patch, key, Jason.decode!(body)["content"]})
          Req.Test.json(conn, %{code: 0})
      end
    end)

    bot("Sandbox Bot")
    endpoint = listen(RintoPMOWeb.Endpoint, :agent_endpoint)
    auth = [authorization: "Bearer #{RintoPMO.Actors.configured_token()}"]
    samples = samples()
    [url] = copied("source", endpoint, endpoint)

    submit = fn event ->
      assert %{status: 202, body: %{"receipt_id" => id, "duplicate" => false}} =
               Req.post!(url, json: event, redirect: false)

      row = Repo.get!(RintoPMO.EventBus.Receipt, id)
      assert row.source == "external/multica"
      assert row.payload == event["payload"]
      Oban.drain_queue(queue: :default, with_recursion: true)
      url = endpoint <> "/api/v1/notifications/receipts/" <> id
      assert %{status: 401} = Req.get!(url)
      assert %{status: 200, body: report} = response = Req.get!(url, headers: auth)
      assert Req.Response.get_header(response, "cache-control") == ["no-store"]
      assert report["accepted_event"] == event
      report
    end

    unmatched = submit.(samples["minimal"])
    assert unmatched["processing"]["state"] == "no_match"
    assert unmatched["deliveries"] == []
    refute_received {:bot_post, _, _}

    browser("agent-configure", endpoint, endpoint, %{
      no_match: unmatched["receipt_id"],
      source: Path.basename(url)
    })

    receipts =
      for state <- ["succeeded", "failed"], into: %{} do
        fail? = state == "failed"
        Agent.update(reject, fn _ -> fail? end)
        event = if fail?, do: samples["minimal"], else: samples["link"]
        event = Map.put(event, "event_id", "sandbox-" <> state)
        report = submit.(event)
        assert report["processing"]["state"] == "matched"
        assert [%{"delivery_id" => uuid, "state" => ^state} = delivery] = report["deliveries"]
        refute Map.has_key?(delivery, "attempt_log")
        assert_receive {:bot_post, ^uuid, card}
        assert card == event["payload"]["card"]
        refute_received {:bot_post, _, _}
        {state, report["receipt_id"]}
      end

    browser("agent-results", endpoint, endpoint, receipts)

    # Same URL and target, native workflow cards must update their own message.
    Agent.update(reject, fn _ -> false end)
    [%{target_ids: targets}] = Routing.rules()

    inputs =
      for type <- EventBus.Gitea.event_types(),
          do: %{"type" => type, "source_id" => Path.basename(url)}

    assert {:ok, _} =
             Routing.create(%{
               "name" => "CI",
               "inputs" => inputs,
               "enabled" => true,
               "target_ids" => targets
             })

    for body <- [workflow(1), completed(workflow(1))] do
      assert %{status: 202} =
               Req.post!(url,
                 json: body,
                 headers: [{"x-gitea-event", "workflow_run"}],
                 redirect: false
               )

      assert %{success: 2, failure: 0} = Oban.drain_queue(queue: :default, with_recursion: true)
    end

    assert_receive {:bot_post, key, _}
    assert_receive {:bot_patch, ^key, content}
    assert content =~ "成功"
    refute_received {:bot_post, _, _}
    refute_received {:bot_patch, _, _}
  end

  test "named Gitea sources keep their copied URLs and route isolated samples by instance" do
    endpoint = listen(RintoPMOWeb.Endpoint, :gitea_endpoint)
    receiver = webhook_receiver()

    [a, b, c] = copied("gitea-configure", endpoint, receiver)

    rules = Routing.rules()

    [start, finish, agent] =
      for name <- ["A 开始 → 研发", "A 结束 → 研发和测试", "A Agent → 测试"],
          do: Enum.find(rules, &(&1.name == name))

    first = route(a, workflow(1), start.id, ["/dev"])
    route(a, completed(workflow(1)), finish.id, ["/dev", "/qa"])

    for other <- [b, c] do
      route(other, workflow(1), nil, [])
      route(other, completed(workflow(1)), nil, [])
    end

    # Same bytes on three addresses, same event key as Gitea on A.
    event = Map.put(samples()["minimal"], "event_id", first.event_id)
    accepted = route(a, event, agent.id, ["/qa"])
    assert accepted.id != first.id
    assert accepted.source == "external/multica"
    for other <- [b, c], do: route(other, event, nil, [])

    assert %{status: 200, body: %{"duplicate" => true, "receipt_id" => id}} =
             Req.post!(a, json: event, redirect: false)

    assert id == accepted.id
    conflict = Map.put(samples()["link"], "event_id", first.event_id)
    assert %{status: 409} = Req.post!(a, json: conflict, redirect: false)
    assert %{success: 0} = Oban.drain_queue(queue: :default, with_recursion: true)
    refute_received {:hook, _, _, _}
    browser("gitea-history", endpoint, receiver)

    for r <- rules, do: assert({:ok, _} = Routing.toggle(r.id, %{"enabled" => false}))
    [dev] = start.target_ids
    [qa] = agent.target_ids
    legacy_matrix(endpoint, receiver, [a, b, c], dev, qa)
  end

  defp webhook_receiver do
    parent = self()

    listen(
      fn conn, _opts ->
        {:ok, body, conn} = Plug.Conn.read_body(conn)
        [key] = Plug.Conn.get_req_header(conn, "idempotency-key")
        send(parent, {:hook, conn.request_path, Jason.decode!(body)["type"], key})
        Plug.Conn.send_resp(conn, 204, "")
      end,
      :webhook_receiver
    )
  end

  @tag :recovery
  test "existing PMO selections are readable and toggleable but cannot be saved again" do
    endpoint = listen(RintoPMOWeb.Endpoint, :stored_endpoint)
    receiver = webhook_receiver()

    {:ok, target} =
      Targets.register(%{
        "channel" => "webhook",
        "name" => "Build",
        "destination_url" => receiver <> "/Build"
      })

    {:ok, rule} =
      Routing.create(%{
        "name" => "Stored",
        "enabled" => true,
        "events" => ["document.created"],
        "target_ids" => [target.id]
      })

    for type <- ["fact.created", "habit.created", "skill.created", "skill.updated", "skill.source_review_needed"] do
      Repo.insert!(%Rule{rule_id: rule.id, source: "pmo", type: type, target_id: target.id})
    end

    browser("stored-pmo", endpoint, receiver)
    [saved] = Routing.rules()
    assert saved.id == rule.id and saved.enabled
    assert saved.events == ["document.created"]
    assert saved.target_ids == [target.id]
  end

  for {width, mixed} <- [{1440, false}, {390, false}, {320, false}, {1440, true}, {320, true}] do
    @tag :recovery
    test "recover a deleted draft source: width=#{width} mixed=#{mixed}" do
      endpoint = listen(RintoPMOWeb.Endpoint, :recovery_endpoint)
      receiver = webhook_receiver()
      {:ok, a} = InboundWebhooks.create(%{"name" => "A"})
      {:ok, b} = InboundWebhooks.create(%{"name" => "B"})

      register = fn name ->
        {:ok, target} =
          Targets.register(%{
            "channel" => "webhook",
            "name" => name,
            "destination_url" => receiver <> "/" <> name
          })

        target.id
      end

      target = register.("Build")
      register.("Unselected")

      rule =
        if unquote(mixed) do
          type = "gitea.workflow_run.completed"

          {:ok, initial} =
            Routing.create(%{
              "name" => "Mixed",
              "enabled" => true,
              "inputs" => [%{"source_id" => b.id, "type" => type}],
              "target_ids" => [target]
            })

          Repo.insert!(%Rule{
            rule_id: initial.id,
            source: "external/gitea",
            type: type,
            target_id: target,
            enabled: false
          })

          initial.id
        end

      browser("recover", endpoint, receiver, %{
        width: unquote(width),
        a: a.id,
        b: b.id,
        target: target,
        rule: rule
      })

      [saved] = Routing.rules()
      assert saved.retired_inputs == []
      assert saved.target_ids == [target]
      b_url = endpoint <> "/webhooks/" <> b.id

      assert %{status: 404} =
               Req.post!(endpoint <> "/webhooks/" <> a.id,
                 json: samples()["minimal"],
                 redirect: false
               )

      if rule do
        assert saved.id == rule
        replacement = Enum.find(InboundWebhooks.list(), &(&1.name == "A"))
        assert replacement.id != a.id
        new_url = endpoint <> "/webhooks/" <> replacement.id
        route(new_url, samples()["minimal"], rule, ["/Build"])
        route(b_url, samples()["minimal"], nil, [])
        route(b_url, completed(workflow(1)), rule, ["/Build"])
        route(new_url, completed(workflow(1)), nil, [])
      else
        route(b_url, samples()["minimal"], nil, [])
        route(b_url, completed(workflow(1)), saved.id, ["/Build"])
      end
    end
  end

  defp workflow(attempt) do
    "apps/rinto_pmo_web/test/fixtures/gitea_workflow_run.json"
    |> File.read!()
    |> Jason.decode!()
    |> put_in(["workflow_run", "run_attempt"], attempt)
  end

  defp completed(sample) do
    sample
    |> Map.put("action", "completed")
    |> put_in(["workflow_run", "status"], "completed")
    |> put_in(["workflow_run", "conclusion"], "success")
  end

  defp route(url, body, rule, paths) do
    headers = if body["workflow_run"], do: [{"x-gitea-event", "workflow_run"}], else: []

    assert %{status: 202, body: %{"duplicate" => false, "receipt_id" => id}} =
             Req.post!(url, json: body, headers: headers, redirect: false)

    row = Repo.get!(Receipt, id)
    assert row.inbound_webhook_id == Path.basename(url)
    assert %{success: n, failure: 0} = Oban.drain_queue(queue: :default, with_recursion: true)
    assert n == 1 + length(paths)
    assert Repo.get!(Oban.Job, row.job_id).state == "completed"
    instance = Repo.get_by!(Instance, receipt_id: id)
    assert instance.result == if(paths == [], do: "no_match", else: "matched")
    deliveries = Repo.all(from(d in Delivery, where: d.instance_id == ^instance.id))
    assert length(deliveries) == length(paths)

    keys =
      for path <- paths do
        assert_receive {:hook, ^path, type, key}
        assert type == row.type
        key
      end

    refute_received {:hook, _, _, _}
    assert Enum.sort(keys) == Enum.sort(Enum.map(deliveries, & &1.id))

    for d <- deliveries do
      assert d.rule_id == rule and d.outcome == "succeeded" and d.attempts == 1
      assert Repo.get!(Oban.Job, d.job_id).state == "completed"
    end

    row
  end

  # Fixture represents the retired state after migration, not a migration test.
  defp legacy_matrix(endpoint, receiver, [a, b, c] = urls, dev, qa) do
    type = "gitea.workflow_run.started"
    selector = fn url -> %{"source_id" => Path.basename(url), "type" => type} end

    assert {:ok, old} =
             Routing.create(%{
               "name" => "旧范围",
               "enabled" => true,
               "inputs" => [selector.(b)],
               "target_ids" => [dev]
             })

    history = route(b, workflow(2), old.id, ["/dev"])
    # Retain the real B delivery while changing only the current selections.
    assert {:ok, _} = Routing.toggle(old.id, %{"enabled" => false})
    active = Repo.get_by!(Rule, rule_id: old.id)
    Repo.update!(Ecto.Changeset.change(active, inbound_webhook_id: nil, enabled: false))
    Repo.insert!(%Rule{source: "external/gitea", type: type, target_id: qa, enabled: false})
    for url <- urls, do: route(url, workflow(3), nil, [])

    params = %{a: Path.basename(a), b: Path.basename(b), prior: history.id, rule: old.id}
    browser("replace-old", endpoint, receiver, params)
    assert Repo.get!(NotificationRule, old.id).enabled
    route(a, workflow(4), old.id, ["/dev"])
    for url <- [b, c], do: route(url, workflow(4), nil, [])

    browser("extend-rule", endpoint, receiver, params)
    for url <- [a, b], do: route(url, workflow(5), old.id, ["/dev", "/qa"])
    route(c, workflow(5), nil, [])
    route(a, samples()["link"], old.id, ["/dev", "/qa"])
    for url <- [b, c], do: route(url, samples()["link"], nil, [])

    assert {:ok, _} = Routing.toggle(old.id, %{"enabled" => false})

    assert {:ok, mixed} =
             Routing.create(%{
               "name" => "混合",
               "enabled" => true,
               "inputs" => [selector.(a), %{"source_id" => nil, "type" => "document.created"}],
               "target_ids" => [qa]
             })

    Repo.insert!(%Rule{
      rule_id: mixed.id,
      source: "external/gitea",
      type: type,
      target_id: qa,
      enabled: false
    })

    assert {:ok, _} = Routing.toggle(mixed.id, %{"enabled" => false})
    route(a, workflow(6), nil, [])
    assert {:ok, _} = Routing.toggle(mixed.id, %{"enabled" => true})
    route(a, workflow(7), mixed.id, ["/qa"])
    for url <- [b, c], do: route(url, workflow(7), nil, [])

    assert {:ok, :ok} =
             Repo.transaction(fn ->
               EventBus.record_document("document.created", %{
                 "document_id" => Ecto.UUID.generate()
               })
             end)

    assert %{success: 2, failure: 0} = Oban.drain_queue(queue: :default, with_recursion: true)
    assert_receive {:hook, "/qa", "document.created", _}
    refute_received {:hook, _, _, _}
    IO.puts("PASS A/B/C targets: old 0/0/0, A 1/0/0, A+B 2/2/0, Agent 2/0/0, mixed 1/0/0 + PMO 1")
  end

  if System.get_env("VERIFY_NOTIFICATION_DELETION") == "1" do
    test "browser verifies notification resource deletion against the real API" do
      endpoint = listen(RintoPMOWeb.Endpoint, :deletion_endpoint)

      receiver =
        listen(fn conn, _opts -> Plug.Conn.send_resp(conn, 204, "") end, :deletion_receiver)

      auth = [authorization: "Bearer #{RintoPMO.Actors.configured_token()}"]
      base = endpoint <> "/api/v1/notifications"
      type = "gitea.workflow_run.started"

      create = fn resource, attrs ->
        assert %{status: 201, body: %{"id" => id}} =
                 Req.post!(base <> "/" <> resource, headers: auth, json: attrs)

        id
      end

      used_source = create.("inbound-webhooks", %{name: "构建来源"})
      free_source = create.("inbound-webhooks", %{name: "备用来源"})

      hook = fn name ->
        create.("targets", %{
          channel: "webhook",
          name: name,
          destination_url: receiver <> "/events"
        })
      end

      used_target = hook.("构建接收器")
      free_target = hook.("备用接收器")

      assert %{status: 200} =
               Req.post!(base <> "/targets/" <> used_target <> "/test", headers: auth)

      assert %{status: 200, body: %{"id" => ^free_target, "version_id" => version_id}} =
               Req.put!(base <> "/targets/" <> free_target,
                 headers: auth,
                 json: %{name: "备用接收器", destination_url: receiver <> "/rotated"}
               )

      refute version_id == free_target

      binding = bot("飞书示例")
      create.("targets", %{channel: "feishu", bot_id: binding.id})

      rule = %{
        name: "已停用的构建规则",
        enabled: true,
        inputs: [%{source_id: used_source, type: type}],
        target_ids: [used_target]
      }

      used_rule = create.("rules", rule)

      sample =
        "apps/rinto_pmo_web/test/fixtures/gitea_workflow_run.json"
        |> File.read!()
        |> Jason.decode!()

      trigger = fn id ->
        Req.post!(endpoint <> "/webhooks/" <> id,
          json: sample,
          headers: [{"x-gitea-event", "workflow_run"}]
        )
      end

      assert %{status: 202} = trigger.(used_source)
      Oban.drain_queue(queue: :default, with_recursion: true)

      assert %{status: 200} =
               Req.patch!(base <> "/rules/" <> used_rule, headers: auth, json: %{enabled: false})

      create.("rules", %{rule | name: "无历史的规则", enabled: false})

      browser("delete-resources", endpoint, receiver)
      assert %{status: 404} = trigger.(free_source)
      assert {:ok, %{state: "ready"}} = Notify.bot(binding.id)
    end
  end

  test "browser configures rules, retries one delivery, and safely removes a bot" do
    notify_config = Application.get_env(:rinto_pmo, Notify, [])
    Application.put_env(:rinto_pmo, Notify, req_options: [plug: {Req.Test, __MODULE__}])
    on_exit(fn -> Application.put_env(:rinto_pmo, Notify, notify_config) end)

    Application.put_env(:rinto_pmo, :event_links, %{"issue" => "https://multica.example/issue/"})
    pid = self()
    failure = start_supervised!({Agent, fn -> false end}, id: :failure)
    Req.Test.set_req_test_to_shared()

    Req.Test.stub(__MODULE__, fn conn ->
      case conn.request_path do
        "/open-apis/auth/v3/tenant_access_token/internal" ->
          Req.Test.json(conn, %{code: 0, tenant_access_token: "fixture", expire: 3600})

        "/open-apis/im/v1/messages" ->
          {:ok, body, conn} = Plug.Conn.read_body(conn)
          %{"receive_id" => name, "uuid" => uuid} = Jason.decode!(body)
          send(pid, {:card, name, uuid})

          if name == "Bot A" and Agent.get(failure, & &1) do
            conn |> Plug.Conn.put_status(403) |> Req.Test.json(%{})
          else
            Req.Test.json(conn, %{code: 0, data: %{message_id: "om-sandbox"}})
          end
      end
    end)

    endpoint = listen(RintoPMOWeb.Endpoint, :endpoint)
    counter = start_supervised!({Agent, fn -> 0 end})

    receiver =
      listen(
        fn conn, _opts ->
          {:ok, body, conn} = Plug.Conn.read_body(conn)

          {tag, status} =
            if Jason.decode!(body)["test"],
              do: {:probe, 204},
              else:
                {:event,
                 if(Agent.get_and_update(counter, &{&1, &1 + 1}) == 0, do: 400, else: 204)}

          send(pid, {tag, Plug.Conn.get_req_header(conn, "idempotency-key")})
          Plug.Conn.send_resp(conn, status, "")
        end,
        :receiver
      )

    a_bot = bot("Bot A")
    auth = [authorization: "Bearer #{RintoPMO.Actors.configured_token()}"]

    assert %{status: 201, body: %{"data" => %{"id" => old_id}}} =
             Req.post!(endpoint <> "/api/v1/publish_webhook_rules",
               headers: auth,
               json: %{
                 name: "旧发布订阅",
                 enabled: true,
                 scope: "all",
                 destination_url: receiver <> "/events"
               }
             )

    [url] = copied("source", endpoint, receiver)
    browser("configure", endpoint, receiver)
    assert {:ok, %{enabled: false}} = RintoPMO.PublishWebhooks.get_rule(old_id)
    assert_receive {:probe, _}

    event = samples()["minimal"]

    assert %{status: 202, body: %{"receipt_id" => agent}} =
             Req.post!(url, json: event, redirect: false)

    Oban.drain_queue(queue: :default, with_recursion: true)
    assert_receive {:event, [key]}
    assert_receive {:card, "Bot A", a}
    assert_receive {:card, "Bot A", b}
    refute a == b
    bot("Bot B")
    browser("retry", endpoint, receiver, %{agent: agent})
    Oban.drain_queue(queue: :default, with_recursion: true)
    assert_receive {:event, [^key]}
    refute_received {:card, _, _}

    assert %{status: 200, body: %{"duplicate" => true}} =
             Req.post!(url, json: event, redirect: false)

    assert %{success: 0} = Oban.drain_queue(queue: :default, with_recursion: true)
    browser("verify", endpoint, receiver)
    assert %{state: "ready", binding_version: 1} = Repo.get!(Bot, a_bot.id)

    assert %{status: 202} =
             Req.post!(url,
               json: %{event | "event_id" => "after-output-removal"},
               redirect: false
             )

    Oban.drain_queue(queue: :default, with_recursion: true)
    assert_receive {:card, "Bot A", _}
    assert_receive {:event, [_]}
    refute_received {:card, _, _}
    refute_received {:event, _}

    Agent.update(failure, fn _ -> true end)

    assert %{status: 202, body: %{"receipt_id" => receipt}} =
             Req.post!(url,
               redirect: false,
               json: %{event | "event_id" => "pending-when-removing-bot"}
             )

    assert %{success: 1} = Oban.drain_queue(queue: :default)

    browser("delete-blockers", endpoint, receiver)
    assert {:ok, _} = Notify.bot(a_bot.id)
    Oban.drain_queue(queue: :default, with_recursion: true)
    assert_receive {:card, "Bot A", failed}
    assert_receive {:event, [_]}
    browser("delete-final", endpoint, receiver)

    assert %{status: 404} =
             Req.delete!(endpoint <> "/api/v1/notify/bots/" <> a_bot.id, headers: auth)

    assert %{status: 200, body: %{"deliveries" => deliveries}} =
             Req.get!(endpoint <> "/api/v1/notifications/receipts/" <> receipt, headers: auth)

    assert %{"state" => "failed", "rule_id" => rule} =
             Enum.find(deliveries, &(&1["delivery_id"] == failed))

    assert %{status: 409, body: %{"error" => %{"code" => "not_retryable"}}} =
             Req.post!(
               endpoint <> "/api/v1/notifications/rules/#{rule}/deliveries/#{failed}/retry",
               headers: auth
             )

    refute_received {:card, _, _}
  end
end
