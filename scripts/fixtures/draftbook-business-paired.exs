# Disposable RINTO-33 integration harness; never pointed at an existing database.
if Mix.env() != :test, do: raise("paired fixture requires MIX_ENV=test")
for app <- [:rinto_pmo, :rinto_pmo_web], do: Application.load(app)
alias RintoPMO.{Repo, Actors}
alias RintoPMOWeb.Endpoint
port = System.fetch_env!("QA_PG_PORT") |> String.to_integer()
Application.put_env(:rinto_pmo, Repo, Keyword.merge(Application.fetch_env!(:rinto_pmo, Repo), port: port, hostname: "127.0.0.1", pool_size: 8))
Application.put_env(:rinto_pmo_web, :mcp_allowed_hosts, ["127.0.0.1", "localhost"])
endpoint_config = Application.fetch_env!(:rinto_pmo_web, Endpoint)
# Override only the listener address; retain the backend's real Bandit limits.
http = Keyword.merge(Keyword.fetch!(endpoint_config, :http), ip: {127, 0, 0, 1}, port: 0)
Application.put_env(:rinto_pmo_web, Endpoint, Keyword.merge(endpoint_config, server: true, http: http))
{:ok, _, _} = Ecto.Migrator.with_repo(Repo, fn repo ->
  Ecto.Migrator.run(repo, Application.app_dir(:rinto_pmo, "priv/repo/migrations"), :up, all: true)
end)
{:ok, _} = Application.ensure_all_started(:rinto_pmo_web)
:ok = Ecto.Adapters.SQL.Sandbox.mode(Repo, :auto)
Mox.set_mox_global()
Mox.stub(RintoPMO.ActorsMock, :list_actors, &Actors.list_actors/0)
Mox.stub(RintoPMO.ActorsMock, :get_actor!, &Actors.get_actor!/1)
Mox.stub(RintoPMO.AttachmentsMock, :get_attachment!, &RintoPMO.Attachments.get_attachment!/1)

# Reuse the backend's signed-form test double; the actual Phoenix endpoints and
# binding transactions run unchanged. Playwright supplies the captured browser
# bytes; the fake only exposes objects that have actually been uploaded/copied.
alias RintoPMO.Attachments.{Key, Storage}
objects = System.fetch_env!("QA_STORAGE_FILES")
Application.put_env(:rinto_pmo, :attachment_direct_upload, RintoPMO.DirectUploadFixture)
:ok = Req.Test.set_req_test_to_shared()
Req.Test.stub(Storage, fn conn ->
  [kind, key] = Enum.take(conn.path_info, -2)
  true = match?({:ok, _}, Key.parse(key)) and not String.contains?(key, ["/", "\\"])
  staged = Path.join(objects, "stage-" <> key)
  bound = Path.join(objects, "bound-" <> key)
  identity = fn bytes -> Base.encode16(:crypto.hash(:sha256, bytes), case: :lower) end
  respond = fn file, type ->
    case File.read(file) do
      {:ok, bytes} ->
        conn
        |> Plug.Conn.put_resp_header("etag", identity.(bytes))
        |> Plug.Conn.put_resp_header("x-fixture-source", identity.(bytes))
        |> Plug.Conn.put_resp_header("content-type", type)
        |> Plug.Conn.put_resp_header("content-length", Integer.to_string(byte_size(bytes)))
        |> Plug.Conn.send_resp(200, if(conn.method == "HEAD", do: "", else: bytes))
      {:error, :enoent} -> Plug.Conn.send_resp(conn, 404, "")
    end
  end
  case {conn.method, kind} do
    {"HEAD", "attachment-uploads"} -> respond.(staged, "text/plain")
    {"PUT", "attachments"} ->
      bytes = File.read!(staged)
      [etag] = Plug.Conn.get_req_header(conn, "x-fixture-identity")
      true = etag == identity.(bytes)
      File.write!(bound, bytes)
      Plug.Conn.send_resp(conn, 200, "")
    {method, "attachments"} when method in ["HEAD", "GET"] -> respond.(bound, "application/octet-stream")
  end
end)

{:ok, owner} = Actors.create_actor(%{kind: :human, name: "Synthetic QA owner", enabled: true})
keys = fn suffixes -> Enum.map(suffixes, &"tool:draft_book-#{&1}") end
issue = fn grants ->
  token = "pmo_mcp_" <> Base.url_encode64(:crypto.strong_rand_bytes(32), padding: false)
  Repo.insert!(%RintoPMO.MCPCredentials.Credential{
    actor_id: owner.id, issued_by_id: owner.id, digest: :crypto.hash(:sha256, token), capability_keys: Enum.sort(grants)
  }, log: false, telemetry_event: nil)
  token
end
{:ok, legacy_book} = RintoPMO.Reviews.create_review(%{title: "Legacy authorization QA"})
{:ok, legacy} = RintoPMO.LegacyDraftFixture.create(legacy_book.id, %{title: "Legacy initial fixture", markdown: "Legacy version one source"})
{:ok, _} = RintoPMO.Reviews.update_document(legacy_book.id, legacy.id, %{title: "Legacy latest fixture", markdown: "Legacy version two source", base_version: 1})
fixture = %{exact: issue.(keys.(~w(get_revision list_annotations))), directory: issue.(keys.(~w(list_revisions))),
  legacy: %{book_id: legacy_book.id, document_id: legacy.id}}

# Rotate only on the writer's SQL COMMIT, after the durable change and before
# the real Web authority code builds the receipt. Test-only synthetic markers
# identify the exact transaction; ordinary reads and fixture setup do not arm it.
rotate = fn -> Application.put_env(:rinto_pmo, Actors, token: Base.url_encode64(:crypto.strong_rand_bytes(32))) end
actor_config = Application.fetch_env!(:rinto_pmo, Actors)
markers = ["QA revoke after committed create", "QA revoke after committed save", "QA revoke after committed annotation"]
:ok = :telemetry.attach("draftbook-paired-receipt", [:rinto_pmo, :repo, :query], fn _, _, metadata, _ ->
  case String.downcase(metadata.query) do
    "commit" -> if Process.delete(:draftbook_paired_rotate), do: rotate.()
    "rollback" -> Process.delete(:draftbook_paired_rotate)
    _ -> if Enum.any?(metadata[:params] || [], &(&1 in markers)), do: Process.put(:draftbook_paired_rotate, true)
  end
end, nil)
{:ok, {{127, 0, 0, 1}, api_port}} = Endpoint.server_info(:http)
File.write!(System.fetch_env!("QA_MCP_FILE"), Jason.encode!(fixture))
File.write!(System.fetch_env!("QA_API_PORT_FILE"), Integer.to_string(api_port))

# A private scratch file switches the test credential; no extra HTTP route.
flag = System.fetch_env!("QA_REVOKE_FLAG")
Enum.each(Stream.interval(50), fn _ ->
  case File.read(flag) do
    {:ok, "restore:" <> _ = cmd} ->
      Application.put_env(:rinto_pmo, Actors, actor_config)
      File.rm!(flag)
      File.write!(flag <> ".ready", cmd)
    {:ok, "rotate:" <> _ = cmd} ->
      rotate.()
      File.rm!(flag)
      File.write!(flag <> ".ready", cmd)
    _ -> :ok
  end
end)
