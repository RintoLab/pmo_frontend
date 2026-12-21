# Disposable RINTO-33 integration harness; never pointed at an existing database.
if Mix.env() != :test, do: raise("paired fixture requires MIX_ENV=test")
for app <- [:rinto_pmo, :rinto_pmo_web], do: Application.load(app)
alias RintoPMO.{Repo, Actors}
alias RintoPMOWeb.Endpoint
port = System.fetch_env!("QA_PG_PORT") |> String.to_integer()
Application.put_env(:rinto_pmo, Repo, Keyword.merge(Application.fetch_env!(:rinto_pmo, Repo), port: port, hostname: "127.0.0.1", pool_size: 8))
Application.put_env(:rinto_pmo_web, :mcp_allowed_hosts, ["127.0.0.1", "localhost"])
Application.put_env(:rinto_pmo_web, Endpoint, Keyword.merge(Application.fetch_env!(:rinto_pmo_web, Endpoint), server: true, http: [ip: {127, 0, 0, 1}, port: 0]))
{:ok, _, _} = Ecto.Migrator.with_repo(Repo, fn repo ->
  Ecto.Migrator.run(repo, Application.app_dir(:rinto_pmo, "priv/repo/migrations"), :up, all: true)
end)
{:ok, _} = Application.ensure_all_started(:rinto_pmo_web)
:ok = Ecto.Adapters.SQL.Sandbox.mode(Repo, :auto)
Mox.set_mox_global()
Mox.stub(RintoPMO.ActorsMock, :list_actors, &Actors.list_actors/0)
Mox.stub(RintoPMO.ActorsMock, :get_actor!, &Actors.get_actor!/1)
{:ok, owner} = Actors.create_actor(%{kind: :human, name: "Synthetic QA owner", enabled: true})
keys = fn suffixes -> Enum.map(suffixes, &"tool:draft_book-#{&1}") end
issue = fn grants ->
  token = "pmo_mcp_" <> Base.url_encode64(:crypto.strong_rand_bytes(32), padding: false)
  Repo.insert!(%RintoPMO.MCPCredentials.Credential{
    actor_id: owner.id, issued_by_id: owner.id, digest: :crypto.hash(:sha256, token), capability_keys: Enum.sort(grants)
  }, log: false, telemetry_event: nil)
  token
end
fixture = %{exact: issue.(keys.(~w(get_revision list_annotations))), directory: issue.(keys.(~w(list_revisions)))}
{:ok, {{127, 0, 0, 1}, api_port}} = Endpoint.server_info(:http)
File.write!(System.fetch_env!("QA_MCP_FILE"), Jason.encode!(fixture))
File.write!(System.fetch_env!("QA_API_PORT_FILE"), Integer.to_string(api_port))

# Rotate only this test endpoint's ActorToken when the paired browser is ready.
# A private scratch file is the trigger, never a new public HTTP route.
flag = System.fetch_env!("QA_REVOKE_FLAG")
Enum.reduce_while(Stream.interval(50), nil, fn _, _ ->
  if File.exists?(flag) do
    Application.put_env(:rinto_pmo, Actors, token: Base.url_encode64(:crypto.strong_rand_bytes(32)))
    File.write!(flag <> ".ready", "rotated")
    {:halt, :ok}
  else
    {:cont, nil}
  end
end)
Process.sleep(:infinity)
