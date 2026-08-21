# Atlas Vector Search indexes

Two indexes, created once in the Atlas UI (Atlas Search → Create Search Index →
**JSON Editor** → Vector Search). They cannot be created by Mongoose — vector
indexes are an Atlas control-plane object, not a collection index.

| File | Database collection | Index name |
|---|---|---|
| `menu_vector_index.json` | `foods` | `menu_vector_index` |
| `knowledge_vector_index.json` | `knowledges` | `knowledge_vector_index` |

The index names must match the constants in `services/menuSearch.js` and
`services/policySearch.js`.

**Every field you pre-filter on must be declared as `type: "filter"`.** An
undeclared field does not error — `$vectorSearch` just returns nothing, which is
easy to mistake for an embedding problem.

`numDimensions` must equal `EMBED_DIMENSIONS` in `services/embeddings.js` (1024).
Changing the embedding model or dimension means dropping and rebuilding both
indexes and re-running `npm run embed`.

Index builds take a minute or two on M0. Wait for status **Active** before
querying, or the aggregation errors.
