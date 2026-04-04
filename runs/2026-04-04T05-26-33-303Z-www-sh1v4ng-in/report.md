# Crawl Report: sh1v4ng.in

## Goal
Map major routes, sections, contact surfaces, downloadable assets, and user journeys for the public portfolio website.

## Coverage
*   **Scope:** Public-facing pages, dynamic content routes, and static assets.
*   **Tech Stack:** Next.js (SPA with SSR), React Server Components (RSC), Vercel hosting.
*   **Status:** Successful navigation across main sections. Minor timeout observed on specific DOM element interaction during crawl, but route discovery remained comprehensive.
*   **Content Volume:** 63 CTF writeups, 27 security notes, 1 research blog.

## Auth
*   **Mode:** Unauthenticated.
*   **Access Level:** Public.
*   **Credentials:** None required or provided.

## Findings
*   **Contact Surfaces:** Email (`shivangtiwari2415@gmail.com`), GitHub, LinkedIn linked in footer.
*   **Downloadable Assets:** PDF Resume available at `/Shivang_Tiwari_CV.pdf`.
*   **Search Functionality:** Active search endpoint (`/search?q=`) supporting tag-based filtering (e.g., `RCE`, `XSS`, `OSINT`).
*   **Professional Info:** SDE-I (Security) at Astra Security; MCA (Cybersecurity) at Amity University.
*   **Technical Artifacts:** Heavy use of RSC payloads (`?_rsc=`) and Next.js static chunks (`/_next/static/`).

## Routes
| Category | Paths |
| :--- | :--- |
| **Main** | `/`, `/#about`, `/#skills` |
| **Content** | `/writeups`, `/blogs`, `/notes`, `/cv` |
| **Dynamic** | `/writeups/[platform]/[slug]` (e.g., tryhackme, 1337up) |
| **Search** | `/search?q=[term]` (Various security tags discovered) |
| **Assets** | `/Shivang_Tiwari_CV.pdf`, `/assets/images/*`, `/assets/tech-logos/*` |
| **Internal** | `/_next/static/*`, `/_vercel/insights/*`, `?_rsc=[hash]` |

## Next steps
1.  **Search Input Testing:** Validate `/search?q=` for XSS or SSRF vulnerabilities given the reflection of query parameters.
2.  **Asset Verification:** Scan `Shivang_Tiwari_CV.pdf` for metadata leakage or embedded scripts.
3.  **Link Integrity:** Verify external links within the 63 writeups for broken references or unauthorized redirects.
4.  **Header Analysis:** Review HTTP security headers (CSP, HSTS) on dynamic RSC responses.