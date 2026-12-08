# Run in a disposable pmo_backend checkout and fresh pgvector test DB (see deploy/dev).
defmodule RintoPMOWeb.RequirementLifecycleClientTest do
  use RintoPMOWeb.ConnCase, async: false

  alias RintoPMO.{EventBus.Receipt, MCPCredentials, Repo, Requirements.StatusEntry}
  alias RintoPMOWeb.MCP.FixtureEndpoint

  setup :set_mox_global

  test "MCP writers, REST client and page see one estimate, separate from the status log", %{
    conn: rest,
    current_actor: owner
  } do
    # The application shell requests the actor directory on a separate HTTP process.
    stub(RintoPMO.ActorsMock, :list_actors, &RintoPMO.Actors.list_actors/0)

    create = fn attrs ->
      rest |> post("/api/v1/requirements", attrs) |> json_response(201) |> get_in(["data", "id"])
    end

    parent = create.(%{title: "Parent"})
    leaf = create.(%{parent_id: parent, title: "Export CSV", description: "Export and verify."})
    sibling = create.(%{parent_id: parent, title: "Open leaf"})
    listener = start_supervised!({Bandit, plug: FixtureEndpoint, ip: {127, 0, 0, 1}, port: 0})
    {:ok, {{127, 0, 0, 1}, port}} = ThousandIsland.listener_info(listener)

    path = "/api/v1/requirements/#{leaf}"
    read_detail = fn -> rest |> get(path) |> json_response(200) |> Map.fetch!("data") end

    write_estimates = fn ->
      before = read_detail.()
      assert before["tracking"]["effective_minutes"] == 15
      assert before["tracking"]["estimate"] == nil
      receipt_count = Repo.aggregate(Receipt, :count)

      for {o, l, p, d, expected} <- [{15, 30, 60, 3, 33}, {30, 60, 120, 5, 65}] do
        {:ok, _, token} =
          MCPCredentials.issue(owner, insert(:multica_agent).id, ["tool:requirement_set_estimate"])

        group = %{"optimistic" => o, "likely" => l, "pessimistic" => p, "difficulty" => d, "complexity" => 3}

        assert write_mcp(port, token, Map.put(group, "id", leaf)) ==
                 Map.put(group, "expected", expected)
      end

      after_write = read_detail.()
      assert after_write["updated_at"] == before["updated_at"]
      assert after_write["status_sequence"] == before["status_sequence"]
      assert after_write["tracking"]["effective_minutes"] == 15
      assert Repo.aggregate(Receipt, :count) == receipt_count

      assert %{"error" => "invalid_requirement_estimate"} =
               rest
               |> put(path <> "/estimate", %{optimistic: 1, likely: 2, pessimistic: 3})
               |> json_response(422)

      # Complexity is required independently of difficulty.
      assert %{"error" => "invalid_requirement_estimate"} =
               rest
               |> put(path <> "/estimate", %{optimistic: 1, likely: 2, pessimistic: 3, difficulty: 3})
               |> json_response(422)

      renamed = rest |> patch(path, %{title: "Renamed CSV"}) |> json_response(200)
      assert renamed["data"]["tracking"]["estimate"] == after_write["tracking"]["estimate"]
      after_write["tracking"]["estimate"]
    end

    # Only the test clock is scripted; the provider still computes every duration.
    start = DateTime.add(DateTime.utc_now(), 1, :day)

    steps = [
      {0, "analyzing"},
      {15, "waiting_execution"},
      {15, "executing"},
      {75, "waiting_acceptance"},
      {1500, "accepting"},
      {1520, "executing"},
      {1550, "waiting_acceptance"},
      {1550, "accepting"},
      {1560, "completed"}
    ]

    before_completion =
      Enum.reduce(Enum.with_index(steps, 1), nil, fn {{minute, status}, sequence},
                                                     saved_estimate ->
        attrs = %{
          command_id: Ecto.UUID.generate(),
          expected_sequence: sequence,
          to_status: status
        }

        attrs =
          if status == "waiting_acceptance",
            do:
              Map.put(attrs, :review_evidence, %{
                issue_id: Ecto.UUID.generate(),
                evidence: "Whole CSV requirement reviewed at fixture revision 1"
              }),
            else: attrs

        entry = rest |> post(path <> "/transitions", attrs) |> json_response(200)

        Repo.get!(StatusEntry, entry["data"]["id"])
        |> Ecto.Changeset.change(occurred_at: DateTime.add(start, minute, :minute))
        |> Repo.update!()

        if status == "waiting_execution", do: write_estimates.(), else: saved_estimate
      end)

    assert %{"expected" => 65} = before_completion
    completed = read_detail.()
    assert completed["status"] == "completed"
    assert completed["tracking"]["estimate"] == before_completion
    assert completed["tracking"]["effective_minutes"] == 135

    {output, code} =
      System.cmd(
        "node",
        [
          "scripts/check-requirement-lifecycle-live.mjs",
          to_string(port),
          parent,
          leaf,
          sibling
        ],
        cd: System.fetch_env!("FRONTEND_ROOT"),
        stderr_to_stdout: true
      )

    assert code == 0, output
    IO.puts(output)
  end

  # Exercise the fixture MCP *HTTP* route with a real scoped test credential.
  # The production endpoint and its publication policy are never changed.
  defp write_mcp(port, token, args) do
    version = "2026-07-28"
    tool = "requirement-set_estimate"

    meta = %{
      "io.modelcontextprotocol/protocolVersion" => version,
      "io.modelcontextprotocol/clientCapabilities" => %{}
    }

    resp =
      Req.post!("http://localhost:#{port}/mcp",
        retry: false,
        redirect: false,
        headers: [
          {"authorization", "Bearer " <> token},
          {"accept", "application/json, text/event-stream"},
          {"mcp-protocol-version", version},
          {"mcp-method", "tools/call"},
          {"mcp-name", tool}
        ],
        json: %{
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: %{name: tool, arguments: args, _meta: meta}
        }
      )

    assert %{status: 200, body: %{"result" => %{"content" => [%{"text" => text}]}}} = resp
    JSON.decode!(text)
  end
end
