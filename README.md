# Bluesky Rewrite

Finds Bluesky posts that link to a news story but don't repeat its headline, so you can see how people describe the story in their own words. A descendant of [Tweet Rewrite](https://github.com/dwillis/tweet_rewrite).

- **Paste a story URL** to see the posts about that story.
- **Enter a site** (`nytimes.com`, `propublica.org`, …) to browse what's being shared from it now, grouped by story.

It is a static site: plain HTML, CSS and JavaScript, no build step, no API keys, no server.

## How it works

- Posts come from Bluesky's public search endpoint (`app.bsky.feed.searchPosts` on `api.bsky.app`), filtered by `url` or `domain`.
- The headline comes from the link cards attached to the posts themselves, so the app never has to fetch the article. If a publication changes a headline, each version seen is treated as a headline.
- A post counts as a rewrite when it has words of its own and they don't contain (or nearly reproduce) any known headline. Link-only posts and share boilerplate are set aside. The rules are in [match.js](match.js).

## Limits

Logged-out Bluesky search returns at most 100 posts per query and refuses pagination. The app asks for both the "top" and "latest" orderings and merges them, so each search covers up to 200 posts. Short links (`nyti.ms`) aren't expanded.

## Run locally

```bash
python3 -m http.server 8765
```

Then open http://localhost:8765. (Opening `index.html` straight from disk won't work, because browsers block JavaScript modules on `file://`.)

## Deploy to GitHub Pages

Push this directory to a GitHub repository, then in **Settings → Pages** choose **Deploy from a branch**, branch `main`, folder `/ (root)`. All paths are relative, so it works at `https://<user>.github.io/<repo>/` as is.
