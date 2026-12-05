# Copy into pmo_backend/apps/rinto_pmo_web/test/ in a disposable backend test checkout.
defmodule RintoPMOWeb.RequirementWorkbenchClientTest do
  use RintoPMOWeb.ConnCase, async: false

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
          archived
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
