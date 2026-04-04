# Crawl Report: sh1v4ng.in

## Goal
Map routes, workflows, and forms for the portfolio website `https://www.sh1v4ng.in` to understand the application structure and attack surface.

## Coverage
*   **Status:** High coverage of main navigation sections.
*   **Discovered URLs:** 200+ (includes significant noise from Next.js `_rsc` parameters).
*   **Key Content:** 63 CTF writeups, 1 research blog, 27 security notes, CV (Page & PDF).
*   **Queue:** ~40-50 unvisited URLs remaining (mostly specific note modules and search variations).

## Auth
*   **Mode:** Unauthenticated.
*   **Access:** Publicly accessible content.
*   **Login:** No authentication mechanisms or protected areas identified.

## Findings
*   **Technology:** Built with **Next.js** (client-side navigation observed).
*   **Parameters:** Frequent use of `_rsc=` query parameters (React Server Components) creating URL variance.
*   **Forms:** Single search form identified using **GET** method (`/search?q=...`).
*   **Assets:** Publicly accessible PDF CV (`/Shivang_Tiwari_CV.pdf`).
*   **Content:** Security-focused content (Writeups, Notes on AWS, Portswigger, etc.).

## Routes
*   `/` (Home)
*   `/#about`, `/#skills` (Anchor links)
*   `/writeups` (CTF solutions)
*   `/blogs` (Articles)
*   `/notes` (Categorized security notes)
*   `/cv` (Web view)
*   `/search` (Search functionality)
*   `/Shivang_Tiwari_CV.pdf` (Direct asset)

## Next steps
1.  **URL Normalization:** Configure crawler to ignore `_rsc` parameters to reduce noise.
2.  **Input Testing:** Test search parameter (`q`) for XSS and Injection vulnerabilities (GET-based).
3.  **Header Analysis:** Verify security headers on PDF download and static assets.
4.  **Content Review:** Scan notes/writeups for accidental secret leakage (API keys, internal IPs).