# Disposable peer: exercise real PMO/Postgres/S3/Oban; only the upstream Multica API is a double.
defmodule Pair151.Upstream do
  import Plug.Conn
  @ready "018cccc4-7abf-7000-8000-000000000075"
  @pending "018cccc4-7abf-7000-8000-000000000076"
  @legacy "018cccc4-7abf-7000-8000-000000000079"
  @agent "018cccc4-7abf-7000-8000-000000000077"
  def legacy_id, do: @legacy
  def init(x), do: x

  def call(c, _) do
    sessions =
      for {id, suffix} <- [{@ready, "ready"}, {@pending, "pending"}, {@legacy, "legacy"}],
          do: %{
            id: id,
            agent_id: @agent,
            title: "Pair151 #{suffix}",
            status: "active",
            updated_at: DateTime.utc_now()
          }

    result =
      case {c.method, c.path_info} do
        {"GET", ["api", "chat", "sessions"]} ->
          {200, sessions}

        {"GET", ["api", "chat", "sessions", id]} ->
          {200, Enum.find(sessions, &(&1.id == id))}

        {"GET", ["api", "chat", "sessions", id, "messages", "page"]} ->
          rows =
            case :ets.lookup(:pair151, id) do
              [{_, row, _}] -> [row]
              [] -> []
            end

          {200, %{messages: rows, next_cursor: nil, has_more: false}}

        {"POST", ["api", "chat", "sessions", id, "messages"]} ->
          {:ok, raw, _} = read_body(c)
          %{"content" => content, "submission_id" => sub} = Jason.decode!(raw)
          message = Ecto.UUID.generate()
          task = Ecto.UUID.generate()

          row = %{
            id: message,
            role: "user",
            content: content,
            chat_session_id: id,
            created_at: DateTime.utc_now()
          }

          receipt = %{
            submission_id: sub,
            message_id: message,
            task_id: task,
            content_sha256: Base.encode16(:crypto.hash(:sha256, content), case: :lower)
          }

          true = :ets.insert_new(:pair151, {id, row, receipt})
          if id == @pending, do: {503, %{}}, else: {201, receipt}

        {"GET", ["api", "chat", "sessions", id, "submissions", sub]} ->
          case :ets.lookup(:pair151, id) do
            [{_, _, %{submission_id: ^sub} = receipt}] -> {200, receipt}
            _ -> {404, %{}}
          end

        {"GET", ["api", "agents"]} ->
          {200, []}

        _ ->
          {404, %{}}
      end

    {code, body} = result
    c |> put_resp_content_type("application/json") |> send_resp(code, Jason.encode!(body))
  end
end

:ets.new(:pair151, [:named_table, :public])

update = fn app, key, changes ->
  Application.put_env(app, key, Keyword.merge(Application.get_env(app, key, []), changes))
end

update.(:rinto_pmo, RintoPMO.Repo,
  database: "pair151_isolated",
  hostname: "127.0.0.1",
  port: String.to_integer(System.fetch_env!("PAIR_DB_PORT"))
)

update.(:rinto_pmo_web, RintoPMOWeb.Endpoint,
  http: [ip: {127, 0, 0, 1}, port: String.to_integer(System.fetch_env!("PORT"))],
  server: true,
  watchers: [],
  code_reloader: false
)

Application.put_env(:rinto_pmo, RintoPMO.MulticaChat.AgentSync, false)

Application.put_env(:rinto_pmo, RintoPMO.MulticaChat.Client,
  origin: "https://localhost:1",
  token: "mul_fixture_only",
  workspace_id: "018cccc4-7abf-7000-8000-000000000078",
  submission_receipts: true,
  req_options: [plug: Pair151.Upstream]
)

Mix.Task.run("ecto.create", ["-r", "RintoPMO.Repo"])
Mix.Task.run("ecto.migrate", ["-r", "RintoPMO.Repo"])
Mix.Task.run("rinto.actors.setup_human", ["--name", "Pair151"])
legacy = Pair151.Upstream.legacy_id()
actor = RintoPMO.Actors.get_owner()

png =
  Base.decode64!(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWZkAAAAASUVORK5CYII="
  )

{:ok, attachment} =
  RintoPMO.Attachments.create_attachment(%{
    actor_id: actor.id,
    filename: "legacy.png",
    content: png
  })

row = %{
  id: Ecto.UUID.generate(),
  role: "user",
  content: "Legacy image\n\n<rinto://attachment/#{attachment.id}>",
  chat_session_id: legacy,
  created_at: DateTime.utc_now()
}

true = :ets.insert_new(:pair151, {legacy, row, nil})
IO.puts("PAIR151_READY")
"verify\n" = IO.gets("")
alias RintoPMO.Attachments.Upload
alias RintoPMO.Repo
uploads = Repo.all(Upload)
2 = Enum.count(uploads, &is_nil(&1.chat_submission_id))
2 = Enum.count(uploads, & &1.chat_bound)
:ok = RintoPMO.Attachments.cleanup_expired(DateTime.add(DateTime.utc_now(), 172_800))
0 = Repo.aggregate(Upload, :count)
{:ok, ^png} = RintoPMO.Attachments.read_attachment(attachment)
IO.puts("PAIR151_CLEAN")
