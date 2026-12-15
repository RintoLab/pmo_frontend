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

          send(parent, {:agent_card, uuid, Jason.decode!(content)})

          if Agent.get(reject, & &1) do
            conn |> Plug.Conn.put_status(400) |> Req.Test.json(%{code: 230_025})
          else
            Req.Test.json(conn, %{code: 0, data: %{message_id: "sandbox-agent"}})
          end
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
    refute_received {:agent_card, _, _}
    browser("agent-configure", endpoint, endpoint, %{no_match: unmatched["receipt_id"], source: Path.basename(url)})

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
        assert_receive {:agent_card, ^uuid, card}
        assert card == event["payload"]["card"]
        refute_received {:agent_card, _, _}
        {state, report["receipt_id"]}
      end

    browser("agent-results", endpoint, endpoint, receipts)
  end

  test "named Gitea sources keep their copied URLs and route isolated samples by instance" do
    endpoint = listen(RintoPMOWeb.Endpoint, :gitea_endpoint)
    parent = self()

    receiver =
      listen(
        fn conn, _opts ->
          {:ok, body, conn} = Plug.Conn.read_body(conn)
          send(parent, {:gitea_delivery, conn.request_path, Jason.decode!(body)["type"]})
          Plug.Conn.send_resp(conn, 204, "")
        end,
        :gitea_receiver
      )

    [a, b, c] = copied("gitea-configure", endpoint, receiver)

    sample =
      "apps/rinto_pmo_web/test/fixtures/gitea_workflow_run.json"
      |> File.read!()
      |> Jason.decode!()

    finished =
      sample
      |> Map.put("action", "completed")
      |> put_in(["workflow_run", "status"], "completed")
      |> put_in(["workflow_run", "conclusion"], "success")

    for {body, type, paths} <- [
          {sample, "gitea.workflow_run.started", ["/dev"]},
          {finished, "gitea.workflow_run.completed", ["/dev", "/qa"]}
        ] do
      headers = [{"x-gitea-event", "workflow_run"}]
      assert %{status: 202} = Req.post!(a, json: body, headers: headers)
      Oban.drain_queue(queue: :default, with_recursion: true)
      for path <- paths, do: assert_receive({:gitea_delivery, ^path, ^type})
      refute_received {:gitea_delivery, _, _}

      for other <- [b, c] do
        assert %{status: 202} = Req.post!(other, json: body, headers: headers, redirect: false)
        Oban.drain_queue(queue: :default, with_recursion: true)
        refute_received {:gitea_delivery, _, _}
      end
    end

    browser("gitea-history", endpoint, receiver)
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
             Req.post!(url, json: %{event | "event_id" => "after-output-removal"}, redirect: false)

    Oban.drain_queue(queue: :default, with_recursion: true)
    assert_receive {:card, "Bot A", _}
    assert_receive {:event, [_]}
    refute_received {:card, _, _}
    refute_received {:event, _}

    Agent.update(failure, fn _ -> true end)

    assert %{status: 202, body: %{"receipt_id" => receipt}} =
             Req.post!(url, redirect: false,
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
