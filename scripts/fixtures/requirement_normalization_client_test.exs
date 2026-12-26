# In an isolated pgvector test checkout, copy this file to apps/rinto_pmo_web/test/.
# Set FRONTEND_ROOT and run MIX_ENV=test mix test apps/rinto_pmo_web/test/requirement_normalization_client_test.exs.
defmodule RintoPMOWeb.RequirementNormalizationClientTest do
  use ExUnit.Case, async: false
  import Hammox
  import Phoenix.ConnTest

  @endpoint RintoPMOWeb.Endpoint

  setup tags do
    RintoPMO.DataCase.setup_sandbox(tags)
    set_mox_global(tags)
    owner = RintoPMO.Factory.insert(:human_profile)
    {:ok, conn: RintoPMOWeb.ConnCase.authenticate(build_conn()), current_actor: owner}
  end

  test "the browser persists normalized requirement descriptions in one submission", %{
    conn: rest,
    current_actor: owner
  } do
    stub(RintoPMO.ActorsMock, :list_actors, &RintoPMO.Actors.list_actors/0)
    stub_with(RintoPMO.TasksMock, RintoPMO.Tasks)
    stub_with(RintoPMO.DocumentsMock, RintoPMO.Documents)
    stub_with(RintoPMO.References.ResolverMock, RintoPMO.References.Resolver)

    {:ok, doc} =
      RintoPMO.Documents.create_document(%{
        actor_id: owner.id,
        title: "Synthetic reference target",
        markdown: "Synthetic block."
      })

    [%{role: :title}, block] = doc.latest_revision.blocks

    parent =
      rest
      |> post("/api/v1/requirements", %{title: "Live normalization parent"})
      |> json_response(201)
      |> get_in(["data", "id"])

    listener =
      start_supervised!(
        {Bandit, plug: RintoPMOWeb.MCP.FixtureEndpoint, ip: {127, 0, 0, 1}, port: 0}
      )

    {:ok, {{127, 0, 0, 1}, port}} = ThousandIsland.listener_info(listener)

    {output, status} =
      System.cmd(
        "node",
        [
          "scripts/check-requirement-normalization-live.mjs",
          to_string(port),
          parent,
          block.block_id
        ], cd: System.fetch_env!("FRONTEND_ROOT"), stderr_to_stdout: true)

    assert status == 0, output
    IO.puts(output)
  end
end
