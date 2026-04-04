# Crawl Report: sh1v4ng.in

## Goal
Map routes, workflows, and forms for the portfolio website `https://www.sh1v4ng.in` to understand the application structure and attack surface.

## Coverage
- **Status:** Comprehensive public mapping.
- **URLs Discovered:** 100+ (including static, dynamic, and asset URLs).
- **Sections Covered:** Home, About, Skills, Writeups, Blogs, Notes, CV, Search.
- **Technology:** Next.js (SPA with React Server Components).

## Auth
- **Mode:** Unauthenticated.
- **Credentials:** None required (Public portfolio).

## Findings
- **Architecture:** Built with Next.js using React Server Components (RSC). Navigation relies on client-side routing with `_rsc` query parameters.
- **Search Functionality:** Implemented via GET request (`/search?q=[term]`). Reflects user input in URL.
- **Content Structure:**
  - **Writeups:** 63+ CTF writeups organized by platform (e.g., TryHackMe, MetaCTF).
  - **Notes:** 27+ security notes categorized by topic (e.g., API Sec, AWS, Blue Team).
  - **Blog:** Single research post identified (`/blogs/a-phishing-tale`).
- **Stability:** Most navigations successful; occasional timeouts on dynamic element clicks during crawl.

## Routes
| Pattern | Example | Method |
| :--- | :--- | :--- |
| **Home** | `/` | GET |
| **Search** | `/search?q=[term]` | GET |
| **Writeups** | `/writeups/[platform]/[slug]` | GET |
| **Blogs** | `/blogs/[slug]` | GET |
| **Notes** | `/notes/[category]` <br> `/notes/[category]-[slug]` | GET |
| **CV** | `/cv` <br> `/Shivang_Tiwari_CV.pdf` | GET |
| **Assets** | `/assets/images/*` <br> `/assets/tech-logos/*` | GET |
| **Next.js Internals** | `/_next/static/*` <br> `/_vercel/insights/*` | GET |

## Next steps
1. **Input Fuzzing:** Test `/search?q=` parameter for XSS, SSRF, or injection vulnerabilities.
2. **Route Enumeration:** Attempt to brute-force undisclosed `[slug]` values in `/writeups/` and `/notes/`.
3. **SPA Testing:** Analyze `_rsc` parameter handling for potential deserialization or logic flaws.
4. **Asset Review:** Inspect `Shivang_Tiwari_CV.pdf` for sensitive PII or internal infrastructure details.
5. **Header Analysis:** Review security headers (CSP, X-Frame-Options) on dynamic vs. static responses.