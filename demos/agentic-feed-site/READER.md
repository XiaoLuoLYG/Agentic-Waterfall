# Public reading in the Waterfall demo

Open the existing demo root. Select a topic, type a request such as “相机买好了，想学拍篮球”, save a story or follow the source link. Recent articles, saved cards and explicit preferences are stored in the current browser. No sign-in is required for public reading.

## Routes

- `/` opens discovery for visitors and resumes the workspace for returning accounts.
- `/?read` opens public reading even if the visitor also has a workspace account.
- `/?workspace` opens the existing identity screen or resumes the account. The transfer button holds the draft in this tab for up to five minutes. It never submits it on arrival. The user edits or sends it in the existing composer.
- `POST /api/reader` is a stateless decision in the existing server. A query, topic and bounded lists of article IDs drive the visitor policy through `runDemo` and `runEpisode`. The action executor collects the candidates, validates the requested ordering and returns the slate. No account, external model credentials, private source configurations, research events or study exports are used for that decision.

## Content

The starting edition is an editorial collection of 30 public originals. Summaries are written for this reader. The visitor policy matches topics, phrases and tags, takes cues from saved stories and previous reading, and spaces out stories from the same publisher. Explicit topic selection limits the search space. Results use deterministic ranking. The authenticated workspace retains the configured model, adaptive agent, research tools and data export. The standalone sample server uses the existing sample workspace policy.

Latest retrieves public Chinese feeds through the existing news adapter. The reader requests up to 48 items, caches successful public batches for ten minutes per server instance, and selects recent stories across publishers. A source outage may leave the list empty. An optional online search sends the search text to Chinese Wikipedia and Hacker News through the existing adapters only after confirmation.

The service receives the query and relevant article IDs to prepare each list. Public reading does not append to the research database. Hosting infrastructure and external destinations have their own request logging policies. A shared computer also shares browser-local saves. Use a separate browser profile for private reading.

## Media

These visual assets accompany links to the original publishers. The website uses WebP encodings and responsive CSS cropping.

- Pillars of Creation, [NASA, ESA, CSA, STScI](https://science.nasa.gov/asset/webb/pillars-of-creation-nircam-image/). Image processing by Joseph DePasquale, Anton M. Koekemoer and Alyssa Pagan. See [ESA/Webb credits and reuse terms](https://esawebb.org/images/weic2216b/) and [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Earthrise, [NASA, Bill Anders, AS08-14-2383](https://science.nasa.gov/resource/apollo-8s-iconic-earthrise/).
- The Met Open Access, CC0. [Katsushika Hokusai](https://www.metmuseum.org/art/collection/search/45434), [Vincent van Gogh](https://www.metmuseum.org/art/collection/search/436535), [Edgar Degas](https://www.metmuseum.org/art/collection/search/436121).
- Other covers are AI illustrations for Waterfall, including the layup illustration from the existing Waterfall homepage film. These illustrations are separate from the source articles. The menu on a card identifies the image credit.

## Verification

Run `node --test test/reader.test.mjs` from this directory. The reader tests use in-memory source responses and the existing action executor. The broader demo test suite requires the i²Agent author snapshot described in the repository reproduction instructions. The browser flow to check is discovery, search, save and reopen, hide and restore, open an original, check history, carry an unsent request into the existing workspace, and send it there.
