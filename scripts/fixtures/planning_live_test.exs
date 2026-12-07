# Copy into apps/rinto_pmo_web/test/ in a disposable backend checkout.
defmodule RintoPMOWeb.PlanningClientTest do
  use RintoPMOWeb.ConnCase, async: false

  alias RintoPMO.{Calendar, Repo, Requirements}
  alias RintoPMO.Requirements.{Estimates, Lifecycle, StatusEntry}
  alias RintoPMO.Tasks.Task

  setup :set_mox_global

  setup do
    for {mock, context} <- [
          {RintoPMO.ProjectsMock, RintoPMO.Projects},
          {RintoPMO.TasksMock, RintoPMO.Tasks},
          {RintoPMO.ActorsMock, RintoPMO.Actors}
        ],
        do: Mox.stub_with(mock, context)

    :ok
  end

  test "real no-Task leaf planning from the browser", %{conn: rest, current_actor: owner} do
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

    business_day = Calendar.planning_today()
    friday = Date.add(Calendar.next_week(business_day), 4)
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

    run_browser(
      "check-planning-live",
      ids ++ Enum.map([friday, monday, tuesday, business_day], &Date.to_iso8601/1)
    )

    refute Repo.exists?(Task)
    assert Enum.map(ids, unchanged) == before
  end

  test "v1.1 current-week drop and working days from the real calendar", %{current_actor: owner} do
    create = create_fixture(insert(:project), owner)
    parent = create.(%{title: "Release group"})
    a = estimated_leaf(create, "Leaf A", 30, %{parent_id: parent.id})
    b = estimated_leaf(create, "Leaf B", 60, %{parent_id: parent.id})
    missing = create.(%{title: "Unestimated leaf", parent_id: parent.id})
    narrow = estimated_leaf(create, "Mobile leaf", 10)
    mon_leaf = estimated_leaf(create, "Monday allocation", 15)
    tue_leaf = estimated_leaf(create, "Tuesday allocation", 20)
    full = estimated_leaf(create, "Full Wednesday", Calendar.daily_capacity(), %{priority: 1})

    monday = ~D[2026-12-07]
    tuesday = Date.add(monday, 1)
    wednesday = Date.add(monday, 2)
    thursday = Date.add(monday, 3)
    friday = Date.add(monday, 4)
    saturday = Date.add(monday, 5)

    {:ok, _} =
      Calendar.import_year(wednesday.year, "planning v1.1 fixture", [
        {thursday, :holiday, "Fixture holiday"},
        {saturday, :workday, "Fixture make-up day"}
      ])

    {:ok, _} = Calendar.put_leave(friday, div(Calendar.daily_capacity(), 2), "Partial leave")
    {:ok, _} = Calendar.put_leave(saturday, 1440, "Full day leave")

    for {r, day} <- [{mon_leaf, monday}, {tue_leaf, tuesday}, {full, wednesday}],
        do: schedule(r, day)

    run_browser("check-planning-v11-live", [
      "week",
      Date.to_iso8601(wednesday),
      parent.id,
      a.id,
      b.id,
      missing.id,
      narrow.id,
      mon_leaf.id,
      tue_leaf.id,
      full.id
    ])

    refute Repo.exists?(Task)
  end

  test "v1.1 closure clears subtree dates; a legal reopen returns to Backlog", %{
    current_actor: owner
  } do
    create = create_fixture(insert(:project), owner)
    parent = create.(%{title: "Closing branch"})
    a = estimated_leaf(create, "Closing leaf A", 15, %{parent_id: parent.id})
    b = estimated_leaf(create, "Closing leaf B", 20, %{parent_id: parent.id})
    reopenable = estimated_leaf(create, "Reopenable leaf", 10)
    outside = estimated_leaf(create, "Unrelated scheduled leaf", 30)
    day = Calendar.planning_today() |> Calendar.monday_of() |> Date.add(2)

    for {status, sequence} <-
          Enum.with_index(
            [:analyzing, :waiting_execution, :executing, :waiting_acceptance, :accepting],
            1
          ) do
      attrs = %{
        "command_id" => Ecto.UUID.generate(),
        "expected_sequence" => sequence,
        "to_status" => to_string(status)
      }

      attrs =
        if status == :waiting_acceptance,
          do:
            Map.put(attrs, "review_evidence", %{
              "issue_id" => Ecto.UUID.generate(),
              "evidence" => "Fixture review"
            }),
          else: attrs

      assert {:ok, _} = Lifecycle.transition(reopenable.id, owner, :rest, attrs)
    end

    for r <- [parent, reopenable, outside], do: schedule(r, day)

    run_browser("check-planning-v11-live", [
      "closure",
      Date.to_iso8601(day),
      parent.id,
      a.id,
      b.id,
      reopenable.id,
      outside.id
    ])

    refute Repo.exists?(Task)
  end

  test "v1.2.2 browsers share the business date; explicit dates and stable allocations do not move",
       %{
         current_actor: owner
       } do
    create = create_fixture(insert(:project), owner)
    explicit = estimated_leaf(create, "Explicit Monday", 15)
    auto_london = estimated_leaf(create, "London automatic", 10)
    auto_shanghai = estimated_leaf(create, "Shanghai automatic", 10)
    long = estimated_leaf(create, "Ten-hour requirement", 600)
    no_capacity = estimated_leaf(create, "Too large for the search window", 130_000)

    today = Calendar.planning_today()
    monday = Calendar.monday_of(today)
    friday = Date.add(monday, 11)
    holiday = Date.add(friday, 3)

    exceptions = [{holiday, :holiday, "Fixture holiday"}]

    exceptions =
      if Date.day_of_week(today) > 5, do: [{today, :workday, nil} | exceptions], else: exceptions

    exceptions
    |> Enum.group_by(fn {day, _, _} -> day.year end)
    |> Enum.each(fn {year, days} ->
      assert {:ok, _} = Calendar.import_year(year, "v1.2.2 fixture", days)
    end)

    run_browser(
      "check-planning-v12-live",
      Enum.map([monday, today, friday, holiday], &Date.to_iso8601/1) ++
        Enum.map([explicit, auto_london, auto_shanghai, long, no_capacity], & &1.id)
    )

    refute Repo.exists?(Task)
  end

  test "reveals the first real allocation beyond the initial four weeks on add and move", %{
    current_actor: owner
  } do
    create = create_fixture(insert(:project), owner)
    pending = estimated_leaf(create, "Late placement", 20)
    scheduled = estimated_leaf(create, "Late move", 25)
    missing = create.(%{title: "Unestimated placement"})

    monday = Calendar.monday_of(Calendar.planning_today())
    friday = Date.add(monday, 4)
    first_available = Date.add(monday, 31)
    schedule(scheduled, monday)

    for day <- Date.range(friday, Date.add(first_available, -1)) do
      assert {:ok, _} = Calendar.put_leave(day, 1440)
    end

    run_browser(
      "check-planning-placement-live",
      Enum.map([monday, friday, first_available], &Date.to_iso8601/1) ++
        [pending.id, scheduled.id, missing.id]
    )

    refute Repo.exists?(Task)
  end

  defp create_fixture(project, owner) do
    fn attrs ->
      {:ok, row} = Requirements.create_requirement(project, attrs, owner.id, :rest)
      row
    end
  end

  defp estimated_leaf(create, title, minutes, attrs \\ %{}) do
    row = create.(Map.put(attrs, :title, title))
    estimate(row, minutes, minutes, minutes)
    row
  end

  defp schedule(row, day) do
    assert {:ok, %{added_count: n}} =
             Requirements.Scheduling.request(row.id, %{"planned_start_on" => Date.to_iso8601(day)})

    assert n > 0
  end

  defp run_browser(script, args) do
    listener =
      start_supervised!(
        {Bandit, plug: RintoPMOWeb.MCP.FixtureEndpoint, ip: {127, 0, 0, 1}, port: 0}
      )

    {:ok, {{127, 0, 0, 1}, port}} = ThousandIsland.listener_info(listener)

    {output, code} =
      System.cmd("node", ["scripts/#{script}.mjs", to_string(port) | args],
        cd: System.fetch_env!("FRONTEND_ROOT"),
        stderr_to_stdout: true
      )

    assert code == 0, output
    IO.puts(output)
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
