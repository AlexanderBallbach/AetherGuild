# Aether Guild | Project Bible & Vision Document

**Version:** 3.0 (LiftCharge design)
**Status:** In Development
**Founder:** Alexander Ballbach
**Organization:** The Aether Guild

---

## 1. Core Vision: A Clinical Research Platform for Anomalous Phenomena

The Aether Guild platform is a **laboratory-grade, collaborative intelligence tool** designed to elevate the study of paranormal, spiritual, and unexplained events from anecdotal accounts into a rigorous, data-driven science.

Its primary purpose is to be a secure, professional, and scientifically-minded platform that empowers a community of "Investigators" to collaboratively map and understand the unexplained. The project is framed as the official **"Aether Guild Global Atlas & Research Archive,"** an integrated system where geospatial data and a deep knowledge base enrich one another.

---

## 2. Design Philosophy

The interface follows the same principles as LiftCharge: a tool people trust, with quiet chrome and rich data. The two products share the principles only, no code or backend.

*   **Color is data.** Threat levels and map layers have color. Buttons, tabs and headings do not. Every level also has a shape and a word.
*   **No decoration.** No gradients, glow, glass, shadows, emoji or accent color, and no text under 13px.
*   **Never hide the state.** Show how old data is. A failed read says it failed; it never looks like "nothing here", and never shows sample data.
*   **Explanations sit behind (i).** On the page: labels, values, instructions and errors.
*   **Type:** IBM Plex Sans for words, Plex Serif for titles, Plex Mono for numbers.
*   **Themes:** System, Light, Dark, and Night (red on black, for fieldwork in the dark). Tokens are at the top of `style.css`; map colors are in `atlas.js`.
*   **Layout:** a side bar on wide screens, a bottom bar on phones. Four pages: Atlas, Experiences (with Circles), Reports, Aetherpedia.
*   **Gamification:** The system for ranks and reputation is subtle and professional, signifying career progression rather than "playing a game." The goal is to reward quality contributions with greater responsibility.

---

## 3. Core Features & Systems Architecture

The platform is a single-page application built on a unified `index.html` shell that dynamically renders two primary views: The Atlas and The Aetherpedia.

### Many paths (`paths/`)

A separate public page at `/paths/`: what religions and cultures believe, where they agree, which had contact, and what each puts at the top of the mountain. It uses the app's theme and fonts and needs no server.

*   **Content** lives in `tools/paths/build.py`. Run `python3 tools/paths/build.py` to write `paths/data.json`. It checks every quote against its source page and writes nothing if one is missing.
*   **A blank square** means not researched, never "no".
*   **Closed practices:** give only the general belief a people has made public. No ceremony steps, songs, objects or sites. When unsure, leave it out.
*   Visitors can't add to it yet. When they can, entries should go through the same private-first engine as reports.

### Known cases (`cases/`)

A layer on the Atlas for cases from published sources, with filters and a list. Each case keeps what people reported, what records show and what may explain it as three separate parts, and says what the checks came to.

*   **What is public:** `cases/cases.json`, the Minnesota cases, each checked twice. The full catalog, the rulings on places and the researchers' notes are not in this repository and stay private. Without `cases.json` nothing about cases appears.
*   **Making the file:** `python3 tools/cases/build.py catalog.json places.json cases/cases.json`.
*   **Places are ruled on by hand,** one by one, in `places.json`: an exact pin for a public place, a blurred area for homes, burial grounds and places known only roughly, or no pin. A case without a ruling is left out.
*   **Publishing** is committing `cases/cases.json`. Read what changed first: it goes live with the merge.

### A. The Geospatial Atlas (Mapping Specification)

The Atlas has been migrated to **MapLibre GL JS** to support vector tiles, 3D terrain, and high-performance rendering.

#### 1. Core Architecture (The Basics)
*   **Layer Control (Basemaps):** A toggle to switch between "Clinical Dark" (vector tiles), "Satellite/Topographic" (for terrain analysis), "Light Mode" (high contrast), and "Heatmap" (density visualization).
*   **Dynamic Clustering:** When zoomed out, thousands of points group into clusters with a count (e.g., "142 Phenomena in MN"). Clicking expands the cluster.
*   **Search & Geocoding:** A clinical search bar that allows investigators to jump to specific coordinates, cities, or named landmarks.
*   **Coordinate Display:** A persistent readout in the header or footer showing the exact Latitude/Longitude of the cursor's current hover position.
*   **Scale Bar:** A metric/imperial scale bar in the corner.
*   **Dynamic Legend:** A smart legend that adapts to show only the symbols relevant to the currently enabled layers.

#### 2. Advanced Layer Systems (Categorized Dropdowns)
Layers are organized into nested dropdowns to manage visual complexity, similar to Google Earth Pro.

*   **Infrastructure Layers (Interference Analysis):**
    *   **Power Grid:** High-voltage lines and substations (to rule out EMF hallucinations).
    *   **Telecoms:** Cell towers and radio antennas.
    *   **Rail Network:** Active and abandoned railway lines.
*   **Hydrological Layers (Energy Theory):**
    *   **Waterways:** Rivers, lakes, and aquifers (tracking the "Stone Tape" theory of energy conduction via water).
*   **Anthropological Layers:**
    *   **Historical Land Use:** Cemeteries, battlefields, and ancient settlements.
    *   **Borders:** Hierarchical borders for Country, State/Province, and Property (with ownership info on hover where available).
*   **Transportation & Pathways:**
    *   **Highways & Streets:** Standard vehicular navigation layers.
    *   **Walkways & Cycle Paths:** Dedicated layers for pedestrian-accessible areas often frequented by investigators.
*   **Labels & Overlays:**
    *   **Place Labels:** Plain white text (in Dark Mode) that dynamically fades out when zooming out to reduce clutter.
    *   **Landmarks:** Overlay for named points of interest.

#### 3. Clinical Field Tools (Interaction)
*   **Zoom Acceleration Slider:** A vertical slider with "+" and "-" buttons that offers smooth, interpolated zooming physics (momentum-based), mimicking Google Earth Pro.
*   **Smooth Keyboard Navigation:** WASD/Arrow keys allow for fluid, diagonal panning with momentum/smoothing, eliminating "jerky" step-movements.
*   **Date slider:** Drag it to see only the reports sent up to a date.
*   **Spatial Filters:** Filter visible pins by manifestation type or environmental conditions (e.g., "Show only pins submitted during a New Moon").
*   **User Geolocation:** A "Center on My Location" button using browser GPS.

#### 4. The Aether Protocols (Unique Features)
*   **Special Marker Bezels:** Markers display different bezels based on their "Validity Score" or "Recency."
*   **Redaction Blur:** "Closed Phenomena" appear as translucent blur zones rather than pins to protect culturally sensitive locations.
*   **Interactive Data Popups:** Clicking a marker opens a detailed glassmorphic popup containing witness logs, metadata, and links to the Aetherpedia.

---

### B. The Clinical Submission Engine

*   **Structured Data:** Investigators file structured "Field Reports" via a detailed modal form.
*   **Manual Entry:** Fields for **EMF (mG), Temperature (°C), and Sound (dB)**.
*   **Automated Metadata Enrichment:**
    *   **Astronomical:** Moon Phase, illumination.
    *   **Environmental:** Weather, barometric pressure.
    *   **Geomagnetic:** Solar Activity (Kp-Index).

### C. The Aetherpedia (The Archive & Wiki)

*   **Functionality:** A dynamic, multi-page knowledge base kept in the Guild's own database.
*   **Wikipedia Integration:**
    *   **Unified Search:** Queries both Aetherpedia and Wikipedia APIs.
    *   **On-Demand Import:** Users can import Wikipedia articles, which are sanitized and stored in the Guild's database with proper attribution.

### D. Experiences and Circles

A place to write down what happened and what it was like: how it felt, what was frightening, what it might mean, what they hope it means or doesn't. It is a different thing from a field report. There is no threat level, no review and no verdict.

*   **Private first.** A new experience is readable by its owner only. Each part can stay private, be shared as written, or be shared in other words. The page shows exactly what others will read before it is saved.
*   **Place.** The exact spot stays private. An area 25 or 5 km across can be shared.
*   **No name unless signed.** A shared experience names nobody and carries no account number, also when its owner answers comments.
*   **Comments and reactions.** By default the owner reads a comment before others can. Reactions show how many, never who.
*   **When someone is unkind.** Owners remove comments, anyone can block a named person or report, three reports hide a comment, and moderators settle reports on the page itself. Reports alone never hide an experience.
*   **Circles.** People around one kind of experience, or an investigation group. Talk, members, and the time and place of gatherings are for members only.
*   **Closed practices** stay out of the shared part. The form asks for that.

### Witness accounts

For something several people were there for. One person names the event and lists who was there, and sends one link. Each person chooses their name, writes alone and seals it.

*   **Nobody reads early.** The server gives out no words but your own until everyone on the list has sealed, also not to the one who started it. Then all accounts open at once, side by side.
*   **Sealed means sealed.** An account can't be changed after that, only taken back. After opening, nobody can write or be added.
*   **No leading.** The event has a name, a date and a place, and no description. The first question is open. Each account says if the person had already talked it over.
*   Rules: `server/witness.sql`. Page: `witness.js`. Nothing in it is public or goes to Merino's ledger.

### E. Investigator Ranking & Peer Review

*   **Meritocracy:** Ranks (Witness to Guild Master) based on contribution quality.
*   **Three-Stage Review:** Community Triage -> Official Review -> Verification & Badging (`Guild Certified`, `Science-Backed`).

### F. Trust, Ethics & Security

*   **Private Pins:** Zero-knowledge encrypted user notes.
*   **Closed Phenomena:** "Sensitivity" flags for restricted content.
*   **Anonymous Research:** Protocols for data sharing in large-scale studies.

---

## 4. Technical Stack & Architecture

*   **Frontend:** Vanilla JavaScript, no build step. Classic scripts share one global, `AG`.
    *   `core.js` settings, theme, DOM helpers. `auth.js` the server and accounts. `reports.js` reading and sending reports. `atlas.js` the map. `aetherpedia.js` articles. `experiences.js` experiences, comments and moderation. `circles.js` circles and gatherings. `witness.js` witness accounts. `app.js` navigation, search, settings.
    *   **Mapping Engine:** **MapLibre GL JS** with OpenFreeMap vector tiles.
    *   **Libraries:** kept in `vendor/` (MapLibre 3.6.2), fonts in `fonts/` (OFL), icons in `icons.svg` (Material Symbols, Apache 2.0).
    *   **After changing a script or `style.css`,** raise its `?v=` in `index.html`, so browsers do not mix old and new files.
*   **Backend:** self-hosted Supabase (Postgres, PostgREST, GoTrue) on the Guild's homelab. The page talks to it at `/supabase-api/` on its own address, with plain `fetch` calls in `auth.js`.
*   **Hosting:** nginx on the homelab, behind a Cloudflare Tunnel, at https://guild.aetherguild.org.

### Tables

`server/guild.sql` makes them and says who may do what. It is safe to run again.

*   `guild_reports`: anyone reads, a signed-in account adds reports under its own name (30 an hour), and changes or deletes its own. A changed report carries the date in `edited_at` and goes back to `pending_review`.
*   `guild_articles`: anyone reads, a signed-in account adds an article that is not there yet. 20 an hour per account.
*   Nobody can change or delete an article, or somebody else's report, through the site. Moderate in Supabase Studio.
*   `server/experiences.sql` holds experiences, comments, circles and gatherings. It follows "held records" in [Merino](https://github.com/AlexanderBallbach/merino) (SPEC 11) and needs Merino's `sql/merino.sql` installed first. The private record and its public part are separate rows, a trigger makes the second from the first, and pages read views that never give out an account id. Publishing, changing and taking back are recorded in Merino's ledger. Private changes are not.
*   To make a moderator: `update guild_people set moderator = true where name = '...'` in psql, after that person has chosen a name on the site.
*   The moon phase is worked out in the browser from the time a report was sent, so it is not stored.

### Accounts

Accounts are shared with the Guild's other sites. The server cannot send mail yet, so there is no password reset by email. To set a new password for somebody by hand, use the admin API with the service key, on the homelab only: `PUT /auth/v1/admin/users/<id>` with `{"password": "..."}`.

---

## 5. Setup & Development

1.  **Run it:** `npm test` checks the map and the experience pages in a real browser, and the database rules in a throwaway Postgres (skipped where Postgres is not installed). First `npm install` and `npx playwright install chromium`.
2.  **Deploy:** merge to `main`. The homelab looks for a new `main` every five minutes and installs it (`server/deploy-guild`). New files at the top level must be added to the list in that script.
3.  **By hand:** changes to `server/guild.sql`, `server/experiences.sql`, `server/witness.sql`, `server/deploy-guild` and `server/guild.aetherguild.org.conf` are not installed by a merge.
4.  **Backups:** the database is dumped every night and each dump is checked (`server/backup-supabase`).

### The front site

`site/` is https://aetherguild.org: plain HTML, no build step, installed with the app. It leads people into the app and keeps nothing they wrote. The newest public stories are read from the server when the page opens.

*   **Logos come from https://logo.aetherguild.org or its command line tool, never drawn by hand.** `node tools/logo/build.js` makes every star in `site/logo/` from `tools/logo/logo.spec.json`.
*   The star has one color for each question about a story. Keep the order in `tools/logo/build.js` and the questions in `index.html` in step.
*   The header and footer are repeated in each page by hand.
*   After changing `site/style.css` or `site/site.js`, raise its `?v=` in every page.
*   nginx: `server/aetherguild.org.conf`, installed by hand like the app's.

This document serves as the master specification for the Aether Guild platform.
