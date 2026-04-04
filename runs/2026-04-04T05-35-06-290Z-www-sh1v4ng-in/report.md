# Crawl Report: sh1v4ng.in

## Goal
Map major routes, sections, contact surfaces, downloadable assets, and user journeys for the public portfolio website.

## Coverage
*   **URLs Discovered:** 90+ endpoints identified.
*   **Scope:** Public-facing pages, client-side transitions, search functionality, and static assets.
*   **Content:** 63 CTF writeups, 1 research blog, 27 security notes, and professional CV.
*   **Tech Stack:** Next.js framework hosted on Vercel (indicated by `_next/static` and `_vercel/insights`).

## Auth
*   **Mode:** Unauthenticated.
*   **Credentials:** None required; all content is publicly accessible.

## Findings
*   **Owner:** Shivang Tiwari (Security Engineer, Astra Security).
*   **Contact Surface:** `shivangtiwari2415@gmail.com` exposed in footer and facts.
*   **Sensitive Assets:** Downloadable CV available at `/Shivang_Tiwari_CV.pdf`.
*   **Functionality:** Search endpoint (`/search?q=`) accepts user input for topics (e.g., "API Fuzzing", "RCE").
*   **Structure:** Single Page Application (SPA) feel with hash fragments (`#about`, `#skills`) and server-side routes.

## Routes
*   **Core:** `/`, `/cv`, `/writeups`, `/blogs`, `/notes`
*   **Assets:** `/Shivang_Tiwari_CV.pdf`, `/assets/images/*`, `/assets/tech-logos/*`
*   **Search:** `/search?q=[Query]` (Topics include Cloud, AI, Pentesting, etc.)
*   **Specific Content:**
    *   `/writeups/tryhackme/[challenge]`
    *   `/notes/[category]` (e.g., `aws-security`, `portswigger`, `powershell`)
*   **Technical:** `/_next/static/*`, `/_vercel/insights/*`

## Next steps
1.  **Asset Review:** Analyze `/Shivang_Tiwari_CV.pdf` metadata for hidden information.
2.  **Input Testing:** Test `/search?q=` parameter for XSS or injection vulnerabilities.
3.  **Contact Verification:** Validate exposed email address for enumeration risks.
4.  **Content Audit:** Review writeups for accidental disclosure of sensitive keys or infrastructure details.