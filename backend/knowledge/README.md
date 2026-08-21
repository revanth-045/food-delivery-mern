# Knowledge base

Prose documents backing the assistant's `search_policies` tool. Unlike the menu,
this content has no schema — the answer to a question is often one paragraph in
the middle of a file, which is what makes it a real retrieval problem.

**Chunking contract:** split on `##` headings, never on character count. Every
`##` section is written to stand alone, so a retrieved chunk is always a complete
answer to something. Keep sections under ~200 words; if one grows past that,
split it into two headings rather than letting the chunker guess.

Each file starts with a `# Title` line used as chunk metadata (`docTitle`).
