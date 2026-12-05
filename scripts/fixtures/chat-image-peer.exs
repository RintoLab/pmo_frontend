# Disposable PMO peer. Multica's normal send and history are the only doubles.
defmodule Pair151.Upstream do
  import Plug.Conn

  @sessions for {last, name} <- [
                  {5, "accepted"},
                  {6, "lost"},
                  {7, "rejected"},
                  {8, "invalid"},
                  {9, "bindfail"},
                  {0, "legacy"}
                ],
                into: %{},
                do: {"018cccc4-7abf-7000-8000-00000000007#{last}", name}
  def id(name), do: Enum.find_value(@sessions, fn {id, n} -> n == name && id end)
  def init(x), do: x

  def call(c, _) do
    sessions =
      for {id, name} <- @sessions do
        %{
          id: id,
          agent_id: "018cccc4-7abf-7000-8000-000000000081",
          title: "Pair151 #{name}",
          status: "active",
          updated_at: DateTime.utc_now()
        }
      end

    case {c.method, c.path_info} do
      {"GET", ["api", "chat", "sessions"]} ->
        json(c, 200, sessions)

      {"GET", ["api", "chat", "sessions", id]} ->
        json(c, 200, Enum.find(sessions, &(&1.id == id)))

      {"GET", ["api", "chat", "sessions", id, "messages", "page"]} ->
        rows = for {_, row} <- :ets.lookup(:pair151, id), do: row
        json(c, 200, %{messages: rows, next_cursor: nil, has_more: false})

      {"POST", ["api", "chat", "sessions", id, "messages"]} ->
        1 = :ets.update_counter(:pair151, {:sends, id}, 1, {{:sends, id}, 0})
        {:ok, raw, _} = read_body(c)
        %{"content" => content, "submission_id" => _} = Jason.decode!(raw)
        [_, uri] = Regex.run(~r/<(rinto:\/\/attachment\/[a-f0-9-]+)>$/, content)
        # Verify an independent reader can obtain and use a download grant before
        # Multica has decided to save, reject, or discard the response.
        Task.async(fn ->
          {:ok, url, _} = RintoPMO.Attachments.download_url(uri)
          {:ok, %{status: 200}} = Req.get(url, retry: false, decode_body: false)
        end)
        |> Task.await(15_000)

        if @sessions[id] == "rejected" do
          json(c, 400, %{error: "rejected"})
        else
          message = Ecto.UUID.generate()

          true =
            :ets.insert_new(
              :pair151,
              {id,
               %{
                 id: message,
                 role: "user",
                 content: content,
                 chat_session_id: id,
                 created_at: DateTime.utc_now()
               }}
            )

          if @sessions[id] == "lost",
            do: Req.Test.transport_error(c, :timeout),
            else: json(c, 201, %{message_id: message, task_id: Ecto.UUID.generate()})
        end

      {_, ["api", "chat", "sessions", _, "submissions", _]} ->
        :ets.insert(:pair151, {:unexpected_lookup, true})
        json(c, 404, %{})

      {"GET", ["api", "agents"]} ->
        json(c, 200, [])

      _ ->
        json(c, 404, %{})
    end
  end

  defp json(c, code, body),
    do: c |> put_resp_content_type("application/json") |> send_resp(code, Jason.encode!(body))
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
  req_options: [plug: Pair151.Upstream]
)

Mix.Task.run("ecto.create", ["-r", "RintoPMO.Repo"])
Mix.Task.run("ecto.migrate", ["-r", "RintoPMO.Repo"])
Mix.Task.run("rinto.actors.setup_human", ["--name", "Pair151"])
alias RintoPMO.{Attachments, Repo}
alias RintoPMO.Attachments.{Upload, Attachment}
# Force an actual failed registration without interfering with the other cases.
Repo.query!(
  "ALTER TABLE attachments ADD CONSTRAINT pair_bind_failure CHECK (filename <> 'cannot-bind.png')"
)

legacy = Pair151.Upstream.id("legacy")
actor = RintoPMO.Actors.get_owner()

png =
  Base.decode64!(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWZkAAAAASUVORK5CYII="
  )

{:ok, attachment} =
  Attachments.create_attachment(%{actor_id: actor.id, filename: "legacy.png", content: png})

true =
  :ets.insert_new(
    :pair151,
    {legacy,
     %{
       id: Ecto.UUID.generate(),
       role: "user",
       content: "Legacy image\n\n<rinto://attachment/#{attachment.id}>",
       chat_session_id: legacy,
       created_at: DateTime.utc_now()
     }}
  )

IO.puts("PAIR151_READY")
"verify\n" = IO.gets("")

for {name, count} <- [
      {"accepted", 1},
      {"rejected", 1},
      {"lost", 1},
      {"invalid", 0},
      {"bindfail", 0}
    ] do
  key = {:sends, Pair151.Upstream.id(name)}
  ^count = :ets.update_counter(:pair151, key, 0, {key, 0})
end

false = :ets.member(:pair151, :unexpected_lookup)
%Upload{id: abandoned} = Repo.get_by!(Upload, filename: "unsent.png")
nil = Repo.get(Attachment, abandoned)
:ok = Attachments.cleanup_expired(DateTime.add(DateTime.utc_now(), 172_800))
nil = Repo.get(Upload, abandoned)
4 = Repo.aggregate(Attachment, :count)
{:ok, ^png} = Attachments.read_attachment(attachment)
IO.puts("PAIR151_CLEAN")
