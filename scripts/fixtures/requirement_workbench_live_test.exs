# Copy into pmo_backend/apps/rinto_pmo_web/test/ in a disposable backend test checkout.
defmodule RintoPMOWeb.RequirementWorkbenchClientTest do
  use RintoPMOWeb.ConnCase, async: false

  alias RintoPMO.{Repo, Requirements.StatusEntry}

  setup :set_mox_global

  test "v14 list-to-detail navigation uses the real provider and preserves position", %{
    conn: rest,
    current_actor: owner
  } do
    stub(RintoPMO.ActorsMock, :list_actors, &RintoPMO.Actors.list_actors/0)
    stub_with(RintoPMO.ProjectsMock, RintoPMO.Projects)
    stub_with(RintoPMO.TasksMock, RintoPMO.Tasks)
    stub_with(RintoPMO.DocumentsMock, RintoPMO.Documents)
    project = insert(:project)

    create = fn attrs ->
      rest |> post("/api/v1/requirements", attrs) |> json_response(201) |> get_in(["data", "id"])
    end

    parent = create.(%{project_slug: project.slug, title: "Workbook parent"})
    branch = create.(%{parent_id: parent, title: "Workbook branch"})

    leaf =
      create.(%{
        parent_id: branch,
        title: "Workbook delivery leaf",
        description: "Stored requirement description."
      })

    rest
    |> put("/api/v1/requirements/#{leaf}/estimate", %{
      optimistic: 30,
      likely: 60,
      pessimistic: 120,
      difficulty: 5,
      complexity: 3
    })
    |> json_response(200)

    for {value, ids} <- [{"API", [parent, branch, leaf]}, {"UI", [parent, leaf]}] do
      {:ok, label} = RintoPMO.Knowledge.Labels.create("area", value)
      for id <- ids do
        rest |> put("/api/v1/requirements/#{id}/labels/#{label.id}", %{}) |> json_response(200)
      end
    end

    create_target = fn title, markdown ->
      rest |> post("/api/v1/documents", %{title: title, kind: "rfc", requirement_id: parent,
        markdown: markdown, actor_id: owner.id}) |> json_response(201) |> get_in(["data", "id"])
    end
    indirect = create_target.("Indirect policy", "Not a direct reference.")
    target = create_target.("Shared policy", "Policy body.\n\n[Indirect](rinto://document/#{indirect})")
    for {title, kind, markdown} <- [
          {"Alpha plan", "plan", "First committed body."},
          {"Beta spec", "spec", "Second committed body."}
        ] do
      rest
      |> post("/api/v1/documents", %{
        title: title, kind: kind, requirement_id: leaf,
        markdown: markdown <> "\n\n[Shared](rinto://document/#{target})", actor_id: owner.id
      })
      |> json_response(201)
    end

    rest |> post("/api/v1/documents", %{title: "季度交付核验：跨项目数据导出的验收条件与兼容性说明",
      kind: "spec", requirement_id: leaf, markdown: "长标题正文。", actor_id: owner.id}) |> json_response(201)

    old_origin = Application.fetch_env(:rinto_pmo_web, :multica_web_origin)
    on_exit(fn ->
      case old_origin do
        {:ok, value} -> Application.put_env(:rinto_pmo_web, :multica_web_origin, value)
        :error -> Application.delete_env(:rinto_pmo_web, :multica_web_origin)
      end
    end)
    Application.put_env(:rinto_pmo_web, :multica_web_origin, "https://multica.example.test")
    {:ok, _} = RintoPMO.Requirements.bind_requirement_issue(leaf, Ecto.UUID.generate(), "menu-test")

    refs_path = "/api/v1/requirements/#{leaf}/document-references"
    assert [%{"id" => ^target}] = rest |> get(refs_path) |> json_response(200) |> Map.fetch!("data")
    denied = build_conn() |> get(refs_path) |> json_response(401)
    refute Map.has_key?(denied, "data")
    refute JSON.encode!(denied) =~ target

    rest |> post("/api/v1/documents", %{title: "Unassigned fixture", kind: "plan", project_id: project.id,
      markdown: "A document available for explicit linking.", actor_id: owner.id}) |> json_response(201)

    archived = create.(%{project_slug: project.slug, title: "Archived audit fixture"})

    rest
    |> post("/api/v1/requirements/#{archived}/transitions", %{
      command_id: Ecto.UUID.generate(),
      expected_sequence: 1,
      to_status: "cancelled"
    })
    |> json_response(200)

    rest
    |> delete("/api/v1/projects/#{project.slug}/requirements/#{archived}", %{})
    |> response(204)

    for index <- 1..36 do
      create.(%{project_slug: project.slug, title: "Workbook fixture #{index}"})
    end

    report =
      create.(%{
        project_slug: project.slug,
        title: "报表能力交付",
        description: "按日期范围导出报表，保持字段与源数据一致。"
      })

    known = create.(%{parent_id: report, title: "导出可读报表"})
    group = create.(%{parent_id: report, title: "异常数据处理"})
    create.(%{parent_id: group, title: "标记金额差异"})
    create.(%{parent_id: report, title: "核验导出数据"})
    closed = create.(%{parent_id: report, title: "旧格式兼容"})

    transition = fn id, sequence, to_status ->
      rest
      |> post("/api/v1/requirements/#{id}/transitions", %{
        command_id: Ecto.UUID.generate(),
        expected_sequence: sequence,
        to_status: to_status
      })
      |> json_response(200)
      |> get_in(["data", "id"])
    end

    transition.(closed, 1, "cancelled")
    start = DateTime.add(DateTime.utc_now(), -180, :minute)

    # Script only the fixture clock. The real tracking read computes the 107 effective minutes.
    for {sequence, status, minute} <- [{1, "analyzing", 0}, {2, "waiting_execution", 107}] do
      known
      |> transition.(sequence, status)
      |> then(&Repo.get!(StatusEntry, &1))
      |> Ecto.Changeset.change(occurred_at: DateTime.add(start, minute, :minute))
      |> Repo.update!()
    end

    rest
    |> put("/api/v1/requirements/#{known}/estimate", %{
      optimistic: 40,
      likely: 80,
      pessimistic: 150,
      difficulty: 5,
      complexity: 3
    })
    |> json_response(200)

    cutoff = DateTime.add(DateTime.utc_now(), 2, :day)

    paired =
      for {name, estimated?, layout} <- [
            {"直接叶子", true, "direct"},
            {"整项用时 · 已估", true, "nested"},
            {"整项用时 · 部分未估", false, "nested"}
          ] do
        rollup = create.(%{project_slug: project.slug, title: name})

        intermediate =
          if layout == "nested", do: create.(%{parent_id: rollup, title: "中间父项"}), else: rollup

        a = create.(%{parent_id: intermediate, title: "A · 已用 60 分"})
        b = create.(%{parent_id: rollup, title: "B · 预估 40 分"})
        # Both cases have the same future cutoff. The accepting interval is initially zero;
        # the real completion command uses the same monotonic timestamp without advancing it.
        for {status, sequence} <-
              Enum.with_index(
                ~w(analyzing waiting_execution executing waiting_acceptance accepting),
                1
              ) do
          command = %{
            command_id: Ecto.UUID.generate(),
            expected_sequence: sequence,
            to_status: status
          }

          command =
            if status == "waiting_acceptance",
              do:
                Map.put(command, :review_evidence, %{
                  issue_id: Ecto.UUID.generate(),
                  evidence: "Fixture whole-item review"
                }),
              else: command

          entry_id =
            rest
            |> post("/api/v1/requirements/#{a}/transitions", command)
            |> json_response(200)
            |> get_in(["data", "id"])

          occurred_at = if sequence == 1, do: DateTime.add(cutoff, -60, :minute), else: cutoff

          Repo.get!(StatusEntry, entry_id)
          |> Ecto.Changeset.change(occurred_at: occurred_at)
          |> Repo.update!()
        end

        for {id, minutes} <- if(estimated?, do: [{a, 60}, {b, 40}], else: [{b, 40}]) do
          rest
          |> put("/api/v1/requirements/#{id}/estimate", %{
            optimistic: minutes,
            likely: minutes,
            pessimistic: minutes,
            difficulty: 5,
            complexity: 3
          })
          |> json_response(200)
        end

        %{parent: rollup, a: a, name: name, estimated: estimated?, layout: layout}
      end

    listener =
      start_supervised!(
        {Bandit, plug: RintoPMOWeb.MCP.FixtureEndpoint, ip: {127, 0, 0, 1}, port: 0}
      )

    {:ok, {{127, 0, 0, 1}, port}} = ThousandIsland.listener_info(listener)

    {:ok, _, read_token} =
      RintoPMO.MCPCredentials.issue(owner, insert(:multica_agent).id, [
        "resource_template:rinto://requirement/{id}"
      ])

    {output, code} =
      System.cmd(
        "node",
        [
          "scripts/check-requirement-workbench-live.mjs",
          to_string(port),
          parent,
          branch,
          leaf,
          archived,
          report,
          known,
          JSON.encode!(paired)
        ],
        cd: System.fetch_env!("FRONTEND_ROOT"),
        env: [{"FIXTURE_READ_TOKEN", read_token}],
        stderr_to_stdout: true
      )

    assert code == 0, output
    IO.puts(output)
    assert ^parent = rest |> get("/api/v1/documents/#{target}") |> json_response(200) |> get_in(["data", "requirement_id"])

    assert %{
             "data" => %{
               "description" => "Updated through the v14 page and persisted.",
               "status" => "analyzing",
               "status_sequence" => 2
             }
           } = rest |> get("/api/v1/requirements/#{leaf}") |> json_response(200)
  end
end
