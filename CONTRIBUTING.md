# Contributing

Issues and pull requests are welcome. For anything larger than a fix, open an issue first.

## Set up

Needs Node 24 or newer.

```
npm ci
npm run typecheck
npm test
```

## Rules for this project

- A link is stored only with the sentence that says so, and that sentence must appear in the stored text.
- An extraction change needs a test built from the wording of a real circular.
- Keep to one request a second, and do not work around a site's block.

## Pull requests

Branch from `main`, keep one change per pull request, and say how you checked it. `main` takes changes only through pull requests with a green `ci` check.
