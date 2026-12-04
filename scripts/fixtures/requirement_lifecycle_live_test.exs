# Copy into pmo_backend/apps/rinto_pmo_web/test/ in an isolated test checkout.
# Set FRONTEND_ROOT to this frontend checkout, then run mix test on that copy.
defmodule RintoPMOWeb.RequirementLifecycleClientTest do
  use RintoPMOWeb.MCPHelpers, async: false
  import RintoPMOWeb.MCPHelpers
  alias RintoPMO.{Repo, Requirements.StatusEntry}
  alias RintoPMOWeb.MCP.Servers.All

  test "TypeScript client against the provider's HTTP endpoint and MCP snapshots" do
    rest = authenticate(build_conn())
    project = insert(:project)
    create = fn attrs ->
      rest |> post("/api/v1/requirements", attrs) |> json_response(201) |> get_in(["data", "id"])
    end
    parent = create.(%{project_slug: project.slug, title: "Parent"})
    leaf = create.(%{parent_id: parent, title: "Export CSV", description: "Export and verify."})
    sibling = create.(%{parent_id: parent, title: "Second leaf"})

    # Only the test log clock is scripted; the provider still calculates every duration.
    # Start ahead of wall time so the server's monotonic cutoff follows these events.
    start = DateTime.add(DateTime.utc_now(), 1, :day)
    step = fn id, sequence, minute, status ->
      attrs = %{command_id: Ecto.UUID.generate(), expected_sequence: sequence, to_status: status}
      attrs = if status == "waiting_acceptance", do: Map.put(attrs, :review_evidence, %{
        issue_id: Ecto.UUID.generate(), evidence: "Whole CSV requirement reviewed at fixture revision 1"
      }), else: attrs
      entry = rest |> post("/api/v1/requirements/#{id}/transitions", attrs) |> json_response(200)
      Repo.get!(StatusEntry, entry["data"]["id"]) |> Ecto.Changeset.change(occurred_at: DateTime.add(start, minute, :minute)) |> Repo.update!()
    end
    estimate = fn id, sequence, kind, resolution ->
      request_id = Ecto.UUID.generate()
      rest |> post("/api/v1/requirements/#{id}/estimate-requests", %{
        request_id: request_id, expected_sequence: sequence, expected_scope_revision: 1, kind: kind
      }) |> json_response(202)
      assert {:ok, %{id: ^request_id}} = call(All, "requirement_estimate_resolve",
        Map.merge(resolution, %{"id" => id, "request_id" => request_id, "attempt" => 1}))
      request_id
    end
    result = fn minutes -> %{"state" => "succeeded", "result" => %{
      "estimated_minutes" => minutes, "difficulty" => "moderate", "rationale" => "Fixture estimate",
      "uncertainty" => "Test data", "skill_version" => "fixture/v1", "reference_snapshot_ids" => []
    }} end

    step.(leaf, 1, 0, "analyzing")
    step.(leaf, 2, 15, "waiting_execution")
    estimate.(leaf, 3, "initial", result.(90))
    step.(leaf, 3, 15, "executing")
    step.(leaf, 4, 75, "waiting_acceptance")
    estimate.(leaf, 5, "reestimate", result.(70))
    step.(leaf, 5, 1500, "accepting")
    step.(leaf, 6, 1520, "executing")
    step.(leaf, 7, 1550, "waiting_acceptance")
    step.(leaf, 8, 1550, "accepting")
    step.(leaf, 9, 1560, "completed")
    step.(sibling, 1, 0, "analyzing")
    step.(sibling, 2, 0, "waiting_execution")
    failed = estimate.(sibling, 3, "initial", %{"state" => "failed", "reason" => "fixture unavailable"})

    {:ok, listener} = start_supervised({Bandit, plug: RintoPMOWeb.Endpoint, ip: {127, 0, 0, 1}, port: 0})
    {:ok, {_ip, port}} = ThousandIsland.listener_info(listener)
    {output, code} = System.cmd("node", ["scripts/check-requirement-lifecycle-live.mjs", to_string(port),
      project.slug, parent, leaf, sibling, failed], cd: System.fetch_env!("FRONTEND_ROOT"), stderr_to_stdout: true)
    assert code == 0, output
    IO.puts(output)
  end
end
