# Run only against a disposable dev database. The web token is configured by
# the caller; this file issues tightly scoped MCP credentials for two fixtures.
if System.get_env("RINTO185_ISOLATED_DB") != "yes" do
  raise "RINTO185_ISOLATED_DB=yes is required (disposable database only)"
end

alias RintoPMO.{Actors, MCPCredentials, Repo}
alias RintoPMO.Actors.Actor

owner = Actors.get_owner() || elem(Actors.create_actor(%{kind: :human, name: "Kenton (fixture)"}), 1)

grants =
  Enum.map(~w(document-update_content document-get_content document-create_annotation document-reply_annotation), &"tool:#{&1}")

agents = for name <- ["甲", "乙"] do
  actor = Repo.insert!(%Actor{source: :multica, kind: :agent, id: UUIDv7.generate(), name: name, enabled: true})
  {:ok, _credential, token} = MCPCredentials.issue(owner, actor.id, grants)
  %{id: actor.id, name: name, token: token}
end

File.write!(System.fetch_env!("RINTO185_FIXTURE"), JSON.encode!(%{owner_id: owner.id, agents: agents}))
