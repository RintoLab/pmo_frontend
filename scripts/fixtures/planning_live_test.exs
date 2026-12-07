# Copy into apps/rinto_pmo_web/test/ in a disposable backend checkout.
defmodule RintoPMOWeb.PlanningClientTest do
  use RintoPMOWeb.ConnCase, async: false

  alias RintoPMO.{Calendar, Repo, Requirements}
  alias RintoPMO.Requirements.{Estimates, Lifecycle, StatusEntry}
  alias RintoPMO.Tasks.Task

  setup :set_mox_global

  test "real no-Task leaf planning from the browser", %{conn: rest, current_actor: owner} do
    for {mock, context} <- [
          {RintoPMO.ProjectsMock, RintoPMO.Projects},
          {RintoPMO.TasksMock, RintoPMO.Tasks},
          {RintoPMO.ActorsMock, RintoPMO.Actors}
        ],
        do: Mox.stub_with(mock, context)

    project = insert(:project)
    second_project = insert(:project)

    create = fn attrs ->
      {:ok, row} = Requirements.create_requirement(project, attrs, owner.id, :rest)
      row
    end

    actual = create.(%{title: "Review actual time"})
    [created] = Lifecycle.entries(actual.id)
    retime(created.id, 0)
    transition(actual, owner, 1, :analyzing, 0)
    transition(actual, owner, 2, :waiting_execution, 200)
    estimate(actual, 90, 90, 90)
    estimate(actual, 10, 10, 10)

    parent = create.(%{title: "Release checklist"})
    middle = create.(%{title: "Nested validation", parent_id: parent.id})
    split = create.(%{title: "Verify manifest", parent_id: middle.id})
    estimate(split, 30, 60, 120)
    missing = create.(%{title: "Inspect packages", parent_id: parent.id})
    existing = create.(%{title: "Already placed", parent_id: parent.id})
    estimate(existing, 30, 30, 30)
    closed = create.(%{title: "Closed branch", parent_id: parent.id})
    hidden = create.(%{title: "Hidden leaf", parent_id: closed.id})
    estimate(hidden, 20, 20, 20)
    Repo.update!(Ecto.Changeset.change(closed, status: :completed))

    {:ok, zero} =
      Requirements.create_requirement(
        second_project,
        %{title: "Cross-project zero"},
        owner.id,
        :rest
      )

    estimate(zero, 0, 0, 0)

    for value <- ["API", "UI"] do
      {:ok, label} = RintoPMO.Knowledge.Labels.create("area", value)

      for row <- if(value == "API", do: [parent, split], else: [parent]) do
        rest
        |> put("/api/v1/requirements/#{row.id}/labels/#{label.id}", %{})
        |> json_response(200)
      end
    end

    friday = Date.add(Calendar.next_week(Date.utc_today()), 4)
    monday = Date.add(friday, 3)
    tuesday = Date.add(monday, 1)
    {:ok, _} = Calendar.put_leave(friday, Calendar.daily_capacity() - 20)

    {:ok, _} =
      Requirements.Scheduling.request(existing.id, %{
        "planned_start_on" => Date.to_iso8601(tuesday)
      })

    ids =
      Enum.map([actual, parent, middle, split, missing, existing, closed, hidden, zero], & &1.id)

    unchanged =
      &{Repo.get!(Requirements.Requirement, &1).status, Lifecycle.entries(&1),
       Requirements.list_multica_issues(Repo.get!(Requirements.Requirement, &1))}

    before = Enum.map(ids, unchanged)
    refute Repo.exists?(Task)

    listener =
      start_supervised!(
        {Bandit, plug: RintoPMOWeb.MCP.FixtureEndpoint, ip: {127, 0, 0, 1}, port: 0}
      )

    {:ok, {{127, 0, 0, 1}, port}} = ThousandIsland.listener_info(listener)
    args = [to_string(port)] ++ ids ++ Enum.map([friday, monday, tuesday], &Date.to_iso8601/1)

    {output, code} =
      System.cmd("node", ["scripts/check-planning-live.mjs" | args],
        cd: System.fetch_env!("FRONTEND_ROOT"),
        stderr_to_stdout: true
      )

    assert code == 0, output
    IO.puts(output)

    refute Repo.exists?(Task)
    assert Enum.map(ids, unchanged) == before
  end

  defp estimate(row, o, l, p) do
    assert {:ok, _} =
             Estimates.replace(row.id, %{
               "optimistic" => o,
               "likely" => l,
               "pessimistic" => p,
               "difficulty" => 1,
               "complexity" => 1
             })
  end

  defp transition(row, owner, expected, status, minute) do
    assert {:ok, entry} =
             Lifecycle.transition(row.id, owner, :rest, %{
               "command_id" => Ecto.UUID.generate(),
               "expected_sequence" => expected,
               "to_status" => to_string(status)
             })

    retime(entry.id, minute)
  end

  defp retime(id, minute) do
    Repo.get!(StatusEntry, id)
    |> Ecto.Changeset.change(
      occurred_at: DateTime.add(~U[2026-01-01 07:00:00.000000Z], minute, :minute)
    )
    |> Repo.update!()
  end
end
