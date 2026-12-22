# circular-trail

Follows RBI and SEBI circulars and shows how each one changes earlier ones, with the sentence that says so. This is not legal advice: statuses and links are "according to the circulars tracked here", were extracted by rules (nothing was checked by a human), and can be wrong or incomplete. Check the quoted sentence and the official source.

> **Status, 22 Dec 2026: early version, with known wrong results.** An independent check by an AI agent found that circulars with similar numbers are sometimes joined into one entry (27 of the 45 entries that hold several numbers). Some circulars therefore show as repealed or rescinded when no text says so, for example CIR/MRD/DP/86/2017, and some repealed ones show "no repeal found". The audit does not catch this. A fix is under way.

## Run it

Needs Node 24 or newer (developed on Node 26) and network access for the first update.

    npm install
    npm run update    # fetch and extract; the first run takes a few minutes
    npm start         # builds the web app, serves http://127.0.0.1:8104
    npm test          # no network
    npm run audit     # checks the database against its stored texts; also run after every update
    npm run mcp       # MCP server on stdio: tools search_circulars, get_trail

`npm run update` takes the latest 120 RBI notifications and the newest 50 or so SEBI circulars and master circulars. The database keeps what earlier updates added; deleting `data/` leaves only the current window. Pages are cached in `.cache/`, and `npm run update -- --reparse` re-reads them after a rule change.

## What you get

- A page per circular: the circular as a sheet tied in red tape, and beside it, in date order, what changed it and what it changed. Each change shows the quoted sentence, the effective date as the text states it and a link to the official page. A long repeal list (268 circulars in rbi:13718) folds into one block with a filter.
- A status: "no repeal found", "repealed from 1 Apr 2027", "repealed, date not stated", "rescinded in part", "possibly affected, read the sentence", "amended 2 times". Never "in force".
- Search on every word in any order, with regulator and status filters; `/feed.xml` is an RSS feed of new changes.
- The MCP tools give the same data; a long trail comes in pages under 20 KB.
- Unofficial: no emblem or logo, and "official" links point only to rbi.org.in and sebi.gov.in.

## How it works

Sources: the RBI notifications feed and pages, and the SEBI listing pages, RSS and circular PDFs (`unpdf`). One request a second, user agent `circular-trail/0.1`. `segment.ts` splits text into sentences, `mentions.ts` finds the circulars named, `decide.ts` decides what a sentence does (repeals, supersedes, amends, unclear, refers to), and `lists.ts` turns each row of an annex into a link for every circular it names. If it is not clear which list a sentence means, its rows are "possibly affected", never "repealed". `identity.ts` joins the different ways one circular is written. Every link is stored with its sentence.

## The audit

It fails on an empty database, on counts more than a tenth below the last run that passed, on a quoted sentence or row that is not in its source, on a repeal or list link whose words do not name the circular, on a whole repeal resting on words that say "in part", on a list from which no row could be read, on a date nobody wrote and on one circular stored twice. It cannot catch a repeal that was never extracted, smaller losses (under a tenth), a wrong target that the same row also names, or a date swapped for another one in the same row. Passing does not prove the data right.

## Known limits

- Coverage is small. SEBI's paging request answered "Unauthorized Request Blocked", so only the first listing pages are read. Circulars known only by name have no text here.
- Everything is machine-made and no person has checked it. "No repeal found" means only that none was found: a tracked text may repeal the circular and still be missed, for example in a jumbled table or under a number written in an unusual way.
- Known misses: in sebi:89245 a circular written only inside a footnote "(superceded ... 2016/58)" is not linked. sebi:94623's two FMC annexures are multi-column tables: entries without a readable number are missing, and those caught are only "possibly affected". In a master circular's list, rows not newly rescinded are "said to be rescinded earlier" from the list they sit in, not checked against the earlier circular.
- rbi:13794 is a PDF with no readable text. Tables and images are not read.
- "the aforesaid circular" and short names resolve only when exactly one circular fits.
- Not legal advice. Read the quoted sentence and the official page.
- `.npmrc` sets `loglevel=silent` so `npm run mcp` keeps stdout clean; npm's own messages are silenced in this folder.
