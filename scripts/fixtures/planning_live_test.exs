# Copy into apps/rinto_pmo_web/test/ in a disposable backend checkout.
defmodule RintoPMOWeb.PlanningClientTest do
  use RintoPMOWeb.ConnCase, async: false

  setup :set_mox_global

  test "real cross-week scheduling and scoped removal", %{conn: rest} do
    for {mock, context} <- [
          {RintoPMO.ProjectsMock, RintoPMO.Projects},
          {RintoPMO.TasksMock, RintoPMO.Tasks},
          {RintoPMO.ActorsMock, RintoPMO.Actors}
        ] do
      Mox.stub_with(mock, context)
    end

    project = insert(:project)

    create = fn attrs ->
      rest |> post("/api/v1/requirements", attrs) |> json_response(201) |> get_in(["data", "id"])
    end

    root = create.(%{project_slug: project.slug, title: "Quarterly delivery"})
    group = create.(%{parent_id: root, title: "Release checklist"})
    alpha = create.(%{parent_id: group, title: "Verify manifest"})
    beta = create.(%{parent_id: group, title: "Inspect packages"})

    for value <- ["API", "UI"] do
      {:ok, label} = RintoPMO.Knowledge.Labels.create("area", value)

      for id <- if(value == "API", do: [group, alpha], else: [group]) do
        rest |> put("/api/v1/requirements/#{id}/labels/#{label.id}", %{}) |> json_response(200)
      end
    end

    make_task = fn owner, title, date ->
      insert(:task,
        project_id: project.id,
        requirement_id: owner,
        title: title,
        planned_start_on: date,
        estimate_optimistic: 30,
        estimate_likely: 30,
        estimate_pessimistic: 30
      )
    end

    a = make_task.(alpha, "Check manifest", nil)
    b = make_task.(alpha, "Verify totals", nil)
    c = make_task.(beta, "Sign package", nil)
    second_project = insert(:project)
    review_owner = create.(%{project_slug: second_project.slug, title: "Release audit"})
    insert(:task, project_id: second_project.id, requirement_id: review_owner, title: "Audit record", planned_start_on: nil)
    next_week = Date.add(RintoPMO.Calendar.current_week(), 7)
    # This week's remaining days are on leave. Next Monday has exactly 30 minutes,
    # already consumed by the unrelated card, so Tuesday is the first available date.
    for day <- Date.range(Date.utc_today(), Date.add(next_week, -1)) do
      {:ok, _} = RintoPMO.Calendar.put_leave(day, 1440)
    end
    {:ok, _} = RintoPMO.Calendar.put_leave(next_week, 450)
    other_owner = create.(%{project_slug: project.slug, title: "Other work"})
    other = make_task.(other_owner, "Unrelated scheduled card", next_week)
    {:ok, _} = RintoPMO.Tasks.add_dependency(c, b.id)

    listener =
      start_supervised!(
        {Bandit, plug: RintoPMOWeb.MCP.FixtureEndpoint, ip: {127, 0, 0, 1}, port: 0}
      )

    {:ok, {{127, 0, 0, 1}, port}} = ThousandIsland.listener_info(listener)

    {output, code} =
      System.cmd(
        "node",
        [
          "scripts/check-planning-live.mjs",
          to_string(port),
          group,
          alpha,
          beta,
          a.id,
          b.id,
          c.id,
          other.id,
          Date.to_iso8601(next_week)
        ], cd: System.fetch_env!("FRONTEND_ROOT"), stderr_to_stdout: true)

    assert code == 0, output
    IO.puts(output)
  end
end
