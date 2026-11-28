# Knowledge base

A project's knowledge base is the set of files the user added because they are about the project. The project's chats search and read them through tools. Embeddings are used only inside the search tool, as a ranking signal: the AI never sees a vector, only the passages a search returns.

Code: `src/main/connectors/projects/knowledge.ts` (files, chunking, search, tools), `src/main/connectors/projects/embed.ts` (the embedding model), `src/main/ai/attach.ts` (chat attachments), `src/main/store/db.ts` (`project_files`, `project_vectors`).

## How a file gets in

1. **Copy and extract** (`keep`): the file is copied into the app's data folder, under `knowledge/<project id>/<file id>/`, so it stays when the original is moved or deleted. Its text is read out once and stored in the `project_files` table, capped at 5M characters.
   - PDF: text per page, each headed `[Page n]`.
   - `.doc`, `.docx`, `.rtf`, `.odt`, `.webarchive`: converted with macOS `textutil` (no text on other platforms).
   - Anything else: read as UTF-8 unless it contains zero bytes.
   - A file with no readable text (a picture, a scan) is still kept, for the user to open.
2. **Chunk** (`passages`): the text is cut into passages of about 1,000 characters, ending at a paragraph, line, sentence or word boundary where there is one in the second half. Passages do not overlap.
3. **Embed** (`indexKnowledge`, `embed`): each passage goes through `Xenova/bge-small-en-v1.5`, a small quantized (`q8`) model that runs locally through `@huggingface/transformers`, so nothing of a file leaves the machine. Each passage becomes a unit-length vector, stored as a blob of 32-bit floats in `project_vectors` with the file id, the passage's offset and the model name.

Indexing runs in the background, one file after another. The model's files (about 35 MB) are fetched from Hugging Face the first time something is embedded and kept in the app's data folder. If the model cannot be loaded, files are left for the next indexing run and are searched by their words alone until then.

Limits: 40 MB per file, 300 files per project.

## How the AI interacts with it

A project's chat is told in its system prompt that the knowledge base exists, with the names of up to 60 files (`knowledgePrompt`), and is given three tools (`knowledgeTools`):

| Tool | What it does |
|---|---|
| `knowledge_list` | Lists the files: id, name, size, characters of readable text. |
| `knowledge_search` | Takes a short query and returns the best-fitting passages, each with its file and offset. |
| `knowledge_read` | Reads up to 30,000 characters of a file from an offset; gives the next offset to read on. |

In a project's chat the tools work on that project's files, and are left out while it has none. In any other chat they reach every project's files, and a project can be named to narrow the search.

The usual flow: the AI searches, judges whether the passages answer the question, and either answers naming the file or calls `knowledge_read` at a passage's offset for more context.

### Search

`searchKnowledge` is a hybrid of two rankings:

- **By words:** every passage is scored by how many of the query's words it contains, plus 2 if it contains the whole phrase and 0.5 for each query word in the file's name.
- **By meaning:** the query is embedded (with the prefix the model expects for questions) and compared with every passage vector in the project by dot product. Because the vectors have unit length, this is cosine similarity.
- **Fusion:** the top 30 of each ranking are merged with reciprocal rank fusion, each passage scoring `1 / (60 + place)` per ranking, so a passage that is high in either comes through.

The top 8 passages are returned. When several projects are searched, each gives up to 5, taken in turn so no project crowds out another, to 12 at most.

The two halves cover each other's weaknesses. Meaning finds a passage that uses different words from the question ("how long do customers have to return something" finds "refund window is 30 days"). Words find exact identifiers, names and error codes, which embeddings handle poorly.

## Compared with chat attachments

A file attached to a chat message (`attach.ts`) has its text pasted straight into the message: 120,000 characters shared equally among up to 5 files. Outside a project, anything past a file's share is cut off and not available to the model.

| | Attachment (no project) | Knowledge base |
|---|---|---|
| Size | 120k characters per message; the rest is lost | 300 files of up to 5M characters each |
| Token cost | Full text sits in the conversation and is re-sent every turn | Only the retrieved passages, about 8 × 1,000 characters per search |
| Persistence | That one chat | Every chat in the project, and all-project search from other chats |
| Finding things | The model reads everything | Search by meaning and by words |
| Whole-document tasks | Better: the model sees it all at once | Worse: it sees fragments unless it reads the file through |

In a project's chat an attached file gets both: its text goes in the message and the file is added to the knowledge base (`attachToKnowledge`), so a long one can be read on with `knowledge_read` and later chats can find it. A file already there under the same name and size is not added again.

## Limitations

- **English only:** `bge-small-en` is an English model. Search by meaning degrades on other languages; search by words still works.
- **Retrieval can miss:** "summarise this whole document", or a question that needs many scattered parts, is a poor fit for 8 passages. The AI has to fall back to `knowledge_read`.
- **No overlap:** an answer that straddles a passage boundary can rank poorly in both halves.
- **Brute force:** each search cuts every file's text into passages again and scans every vector. Fine at the current limits; the first thing to slow down with large knowledge bases.
- **No text, no search:** scans and pictures are kept but cannot be searched, as there is no OCR.
- **Changing the model:** vectors are stored with the model's name and only compared with vectors of the same model, so a new `EMBED_MODEL` means every file is indexed again.
