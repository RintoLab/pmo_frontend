# Copy into pmo_backend/apps/rinto_pmo_web/test/ in a disposable backend test checkout.
defmodule RintoPMOWeb.RequirementWorkbenchClientTest do
  use RintoPMOWeb.ConnCase, async: false

  alias RintoPMO.{Repo, Requirements.StatusEntry}

  setup :set_mox_global

  test "v14 list-to-detail navigation uses the real provider and preserves position", %{
    conn: rest
  } do
    stub(RintoPMO.ActorsMock, :list_actors, &RintoPMO.Actors.list_actors/0)
    stub(RintoPMO.ProjectsMock, :list_projects, &RintoPMO.Projects.list_projects/0)
    stub(RintoPMO.ProjectsMock, :get_project_by_slug!, &RintoPMO.Projects.get_project_by_slug!/1)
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
      difficulty: 5
    })
    |> json_response(200)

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
      difficulty: 5
    })
    |> json_response(200)

    listener =
      start_supervised!(
        {Bandit, plug: RintoPMOWeb.MCP.FixtureEndpoint, ip: {127, 0, 0, 1}, port: 0}
      )

    {:ok, {{127, 0, 0, 1}, port}} = ThousandIsland.listener_info(listener)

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
          known
        ],
        cd: System.fetch_env!("FRONTEND_ROOT"),
        stderr_to_stdout: true
      )

    assert code == 0, output
    IO.puts(output)

    assert %{
             "data" => %{
               "description" => "Updated through the v14 page and persisted.",
               "status" => "analyzing",
               "status_sequence" => 2
             }
           } = rest |> get("/api/v1/requirements/#{leaf}") |> json_response(200)
  end
end
