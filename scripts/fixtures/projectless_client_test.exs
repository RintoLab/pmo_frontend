# Copy into apps/rinto_pmo_web/test/ in a disposable backend checkout. Set
# FRONTEND_ROOT to this frontend checkout and run mix test on the copied file.
defmodule RintoPMOWeb.ProjectlessClientTest do
  use RintoPMOWeb.ConnCase, async: false

  setup :set_mox_global

  test "requirements, related tasks, planning and documents need no project", %{
    conn: conn,
    current_actor: owner
  } do
    stub_with(RintoPMO.TasksMock, RintoPMO.Tasks)
    stub_with(RintoPMO.DocumentsMock, RintoPMO.Documents)
    stub_with(RintoPMO.ActorsMock, RintoPMO.Actors)
    stub_with(RintoPMO.AnnotationsMock, RintoPMO.Annotations)

    req =
      conn
      |> post("/api/v1/requirements", %{title: "Shipment checklist"})
      |> json_response(201)
      |> get_in(["data", "id"])

    conn
    |> post("/api/v1/tasks", %{title: "Check manifest", requirement_id: req})
    |> json_response(201)

    conn
    |> post("/api/v1/documents", %{
      title: "Manifest policy",
      markdown: "Compare each entry with the manifest.",
      actor_id: owner.id,
      requirement_id: req
    })
    |> json_response(201)

    listener =
      start_supervised!(
        {Bandit, plug: RintoPMOWeb.MCP.FixtureEndpoint, ip: {127, 0, 0, 1}, port: 0}
      )

    {:ok, {{127, 0, 0, 1}, port}} = ThousandIsland.listener_info(listener)

    {out, status} =
      System.cmd("node", ["scripts/check-projectless-client.mjs", to_string(port), req],
        cd: System.fetch_env!("FRONTEND_ROOT"),
        stderr_to_stdout: true
      )

    assert status == 0, out
    IO.puts(out)
  end
end
