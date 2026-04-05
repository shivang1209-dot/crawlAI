import { access } from "node:fs/promises";
import path from "node:path";
import { chromium, } from "playwright";
import { DEFAULT_HEADLESS, DEFAULT_LOGIN_FLOW_MAX_ATTEMPTS, DEFAULT_LOGIN_HASH_WAIT_MS, DEFAULT_LOGIN_POST_SUBMIT_WAIT_MS, DEFAULT_NAVIGATION_TIMEOUT_MS, DEFAULT_POST_ACTION_SETTLE_MS, } from "../config.js";
import { ensureDir } from "../utils/fs.js";
import { logWarn } from "../utils/logger.js";
import { allowedOriginsFromBrief } from "../utils/origins.js";
import { resolveLoginPlan } from "./auth.js";
function normalizeUrl(url, base) {
    return new URL(url, base).toString();
}
async function fileExists(filePath) {
    try {
        await access(filePath);
        return true;
    }
    catch {
        return false;
    }
}
export class BrowserRuntime {
    browser;
    context;
    page;
    brief;
    screenshotsDir;
    authStatePath;
    resumeState;
    loginPlanner;
    allowedOrigins = new Set();
    recentRequests = [];
    recentResponses = new Map();
    authSatisfied = false;
    constructor(options) {
        this.brief = options.brief;
        this.screenshotsDir = options.screenshotsDir;
        this.authStatePath = options.authStatePath;
        this.resumeState = options.resumeState;
        this.loginPlanner = options.loginPlanner;
        for (const origin of allowedOriginsFromBrief(options.brief)) {
            this.allowedOrigins.add(origin);
        }
    }
    async launch() {
        await ensureDir(this.screenshotsDir);
        const storageState = (await fileExists(this.authStatePath)) ? this.authStatePath : undefined;
        this.browser = await chromium.launch({
            headless: DEFAULT_HEADLESS,
            proxy: this.brief.proxyServer ? { server: this.brief.proxyServer } : undefined,
        });
        this.context = await this.browser.newContext({
            storageState,
            ignoreHTTPSErrors: Boolean(this.brief.ignoreHttpsErrors),
        });
        this.context.setDefaultNavigationTimeout(DEFAULT_NAVIGATION_TIMEOUT_MS);
        this.page = await this.context.newPage();
        this.context.on("request", (request) => {
            this.trackRequest(request);
        });
        this.context.on("response", (response) => {
            this.trackResponse(response);
        });
        const initialUrl = this.resumeState?.lastUrl ||
            (this.brief.crawlMode === "authenticated" && this.brief.loginUrl
                ? this.brief.loginUrl
                : this.brief.targetUrl);
        await this.page.goto(initialUrl, { waitUntil: "domcontentloaded" });
        if (this.brief.crawlMode === "authenticated") {
            await this.ensureAuthenticated();
        }
    }
    getCurrentUrl() {
        if (!this.page) {
            throw new Error("Browser not initialized.");
        }
        return this.page.url();
    }
    getAuthStatePath() {
        return this.authStatePath;
    }
    async captureObservation(step) {
        if (!this.page) {
            throw new Error("Browser not initialized.");
        }
        const screenshotPath = path.join(this.screenshotsDir, `step-${String(step).padStart(3, "0")}.png`);
        await this.page.screenshot({ path: screenshotPath, fullPage: true });
        const raw = await this.page.evaluate(() => {
            function cssPath(element) {
                if (element.id) {
                    return `#${CSS.escape(element.id)}`;
                }
                const parts = [];
                let current = element;
                while (current && current.nodeType === Node.ELEMENT_NODE) {
                    const tagName = current.tagName.toLowerCase();
                    const parent = current.parentElement;
                    if (!parent) {
                        parts.unshift(tagName);
                        break;
                    }
                    const siblings = Array.from(parent.children).filter((child) => child.tagName === current?.tagName);
                    const index = siblings.indexOf(current) + 1;
                    parts.unshift(`${tagName}:nth-of-type(${index})`);
                    current = parent;
                }
                return parts.join(" > ");
            }
            function textContent(element) {
                return (element.innerText || element.textContent || "")
                    .replace(/\s+/g, " ")
                    .trim();
            }
            function pick(selector, limit) {
                return Array.from(document.querySelectorAll(selector))
                    .slice(0, limit)
                    .map((element) => {
                    const htmlElement = element;
                    return {
                        selector: cssPath(element),
                        tagName: element.tagName.toLowerCase(),
                        role: htmlElement.getAttribute("role") ?? "",
                        text: textContent(htmlElement).slice(0, 160),
                        href: element instanceof HTMLAnchorElement ? element.href : undefined,
                        name: htmlElement.getAttribute("name") ?? undefined,
                        type: htmlElement.getAttribute("type") ?? undefined,
                        placeholder: htmlElement.getAttribute("placeholder") ?? undefined,
                    };
                });
            }
            function collectForms() {
                return Array.from(document.forms).slice(0, 15).map((form) => ({
                    selector: cssPath(form),
                    method: form.method || "get",
                    action: form.action || "",
                    fields: Array.from(form.querySelectorAll("input, textarea, select"))
                        .slice(0, 20)
                        .map((field) => {
                        const htmlField = field;
                        const id = htmlField.getAttribute("id");
                        const label = id
                            ? document.querySelector(`label[for="${CSS.escape(id)}"]`)?.textContent
                            : field.closest("label")?.textContent;
                        return {
                            selector: cssPath(field),
                            name: htmlField.getAttribute("name") ?? undefined,
                            type: htmlField.getAttribute("type") ?? undefined,
                            placeholder: htmlField.getAttribute("placeholder") ?? undefined,
                            label: label?.replace(/\s+/g, " ").trim() ?? undefined,
                        };
                    }),
                }));
            }
            const spaSignals = [
                document.querySelector("[data-reactroot], #__next, #root, #app")
                    ? "frontend-shell"
                    : "",
                Array.from(document.scripts).some((script) => (script.src || "").includes("_next"))
                    ? "nextjs"
                    : "",
                Array.from(document.scripts).some((script) => (script.src || "").includes("webpack"))
                    ? "bundled-js"
                    : "",
                window.history.length > 1 ? "history-navigation" : "",
            ].filter(Boolean);
            return {
                title: document.title,
                headings: Array.from(document.querySelectorAll("h1, h2, h3"))
                    .slice(0, 10)
                    .map((element) => (element.textContent || "").replace(/\s+/g, " ").trim())
                    .filter(Boolean),
                forms: collectForms(),
                textExcerpt: (document.body?.innerText ?? "")
                    .replace(/\s+/g, " ")
                    .trim()
                    .slice(0, 5000),
                sameOriginLinks: pick("a[href]", 120),
                buttons: pick("button, input[type=button], input[type=submit], [role=button]", 40),
                inputs: pick("input, textarea, select", 40),
                spaSignals,
            };
        });
        const sameOriginLinks = raw.sameOriginLinks.filter((link) => {
            if (!link.href) {
                return false;
            }
            try {
                return this.allowedOrigins.has(new URL(link.href).origin);
            }
            catch {
                return false;
            }
        });
        return {
            timestamp: new Date().toISOString(),
            step,
            url: this.page.url(),
            title: raw.title,
            headings: raw.headings,
            forms: raw.forms,
            textExcerpt: raw.textExcerpt,
            sameOriginLinks,
            buttons: raw.buttons,
            inputs: raw.inputs,
            recentRequests: this.recentRequests.slice(-20),
            spaSignals: raw.spaSignals,
            screenshotPath,
        };
    }
    async executeAction(action) {
        if (!this.page) {
            throw new Error("Browser not initialized.");
        }
        const currentUrl = this.page.url();
        try {
            switch (action.type) {
                case "navigate": {
                    const resolvedUrl = normalizeUrl(action.url, currentUrl);
                    this.assertAllowedUrl(resolvedUrl);
                    await this.page.goto(resolvedUrl, { waitUntil: "domcontentloaded" });
                    break;
                }
                case "click": {
                    await this.page.locator(action.selector).first().click({ timeout: 10_000 });
                    await this.page.waitForTimeout(DEFAULT_POST_ACTION_SETTLE_MS);
                    break;
                }
                case "back": {
                    await this.page.goBack({ waitUntil: "domcontentloaded" });
                    break;
                }
                case "fill": {
                    await this.page.locator(action.selector).first().fill(action.value, {
                        timeout: 10_000,
                    });
                    break;
                }
                case "select": {
                    await this.page.locator(action.selector).first().selectOption(action.value);
                    break;
                }
                case "press": {
                    await this.page.locator(action.selector).first().press(action.key, {
                        timeout: 10_000,
                    });
                    await this.page.waitForTimeout(DEFAULT_POST_ACTION_SETTLE_MS);
                    break;
                }
                case "scroll": {
                    await this.page.evaluate((pixels) => window.scrollBy(0, pixels), action.pixels);
                    break;
                }
                case "wait": {
                    await this.page.waitForTimeout(action.ms);
                    break;
                }
                case "finish": {
                    break;
                }
                default: {
                    const exhaustiveCheck = action;
                    throw new Error(`Unknown action: ${JSON.stringify(exhaustiveCheck)}`);
                }
            }
            return {
                action,
                ok: true,
                message: "Action executed successfully.",
                url: this.page.url(),
                timestamp: new Date().toISOString(),
            };
        }
        catch (error) {
            return {
                action,
                ok: false,
                message: error instanceof Error ? error.message : String(error),
                url: this.page.url(),
                timestamp: new Date().toISOString(),
            };
        }
    }
    async close() {
        await this.page?.close();
        await this.context?.close();
        await this.browser?.close();
    }
    trackRequest(request) {
        try {
            const url = request.url();
            if (!this.allowedOrigins.has(new URL(url).origin)) {
                return;
            }
            this.recentRequests.push({
                method: request.method(),
                resourceType: request.resourceType(),
                status: this.recentResponses.get(url),
                url,
            });
            if (this.recentRequests.length > 60) {
                this.recentRequests.splice(0, this.recentRequests.length - 60);
            }
        }
        catch {
            // Ignore malformed URLs from browser internals.
        }
    }
    trackResponse(response) {
        this.recentResponses.set(response.url(), response.status());
    }
    async ensureAuthenticated() {
        if (!this.page || !this.context) {
            throw new Error("Browser not initialized.");
        }
        if (await this.isAuthenticated()) {
            this.authSatisfied = true;
            return;
        }
        if (!this.brief.loginUrl) {
            throw new Error("Authenticated crawl requires a login URL.");
        }
        const hasPrompt = (this.brief.credentialsPrompt?.trim() ?? "").length > 0;
        const hasCredentialKeys = Object.keys(this.brief.credentials).length > 0;
        if (!hasPrompt && !hasCredentialKeys) {
            throw new Error("Authenticated mode requires a credentials prompt or key/value credentials in the brief.");
        }
        if (hasPrompt && !this.loginPlanner) {
            throw new Error("Authenticated crawl with a credentials prompt requires a login planner (LLM).");
        }
        for (let attempt = 1; attempt <= DEFAULT_LOGIN_FLOW_MAX_ATTEMPTS; attempt += 1) {
            if (attempt > 1) {
                logWarn(`Login attempt ${String(attempt)}/${String(DEFAULT_LOGIN_FLOW_MAX_ATTEMPTS)} (post-login check or form mapping failed previously).`);
            }
            await this.page.goto(this.brief.loginUrl, { waitUntil: "domcontentloaded" });
            await this.page.waitForLoadState("networkidle", { timeout: 12_000 }).catch(() => {
                /* SPAs may never go fully idle; ignore */
            });
            await this.page.waitForTimeout(800);
            const loginPlan = await resolveLoginPlan(this.page, this.brief, this.loginPlanner);
            if (loginPlan.length === 0) {
                if (attempt === DEFAULT_LOGIN_FLOW_MAX_ATTEMPTS) {
                    throw new Error("Could not map credentials to login form fields. Check the login URL, try a clearer credentials prompt, or add post-login URL/selector.");
                }
                logWarn("No login field mapping; retrying after short wait.");
                await this.page.waitForTimeout(1500 * attempt);
                continue;
            }
            for (const step of loginPlan) {
                await this.page.locator(step.selector).first().fill(step.value, { timeout: 15_000 });
            }
            const submitButton = this.page
                .locator("button[type=submit], input[type=submit], button:has-text('Sign in'), button:has-text('Sign In'), button:has-text('Log in'), button:has-text('Login'), button:has-text('Submit')")
                .first();
            if ((await submitButton.count()) > 0) {
                await submitButton.click();
            }
            else {
                await this.page.keyboard.press("Enter");
            }
            await this.page.waitForLoadState("domcontentloaded").catch(() => {
                /* navigation may be in-app only */
            });
            await this.page.waitForTimeout(DEFAULT_LOGIN_POST_SUBMIT_WAIT_MS);
            await this.waitForLoginHashToLeaveRoute();
            if (await this.isAuthenticated()) {
                this.authSatisfied = true;
                await this.context.storageState({ path: this.authStatePath });
                return;
            }
            logWarn(`Post-login check failed (attempt ${String(attempt)}/${String(DEFAULT_LOGIN_FLOW_MAX_ATTEMPTS)}); URL: ${this.page.url()}`);
            if (attempt < DEFAULT_LOGIN_FLOW_MAX_ATTEMPTS) {
                await this.page.waitForTimeout(1000 * attempt);
            }
        }
        throw new Error([
            "Login did not succeed after",
            String(DEFAULT_LOGIN_FLOW_MAX_ATTEMPTS),
            "attempts. Set post-login URL prefix or a visible CSS selector, or confirm credentials / server URL.",
        ].join(" "));
    }
    async waitForLoginHashToLeaveRoute() {
        if (!this.page || !this.brief.loginUrl) {
            return;
        }
        let loginHashRoute = "";
        try {
            const loginRef = new URL(this.brief.loginUrl);
            loginHashRoute = loginRef.hash.replace(/^#\/?/, "").split("?")[0].toLowerCase();
        }
        catch {
            return;
        }
        if (!loginHashRoute.includes("login")) {
            return;
        }
        await this.page
            .waitForFunction((stayOn) => {
            const h = window.location.hash.replace(/^#\/?/, "").split("?")[0].toLowerCase();
            if (!h) {
                return true;
            }
            return h !== stayOn && !h.startsWith(`${stayOn}/`);
        }, loginHashRoute, { timeout: DEFAULT_LOGIN_HASH_WAIT_MS })
            .catch(() => {
            /* Hash may not change on some apps; isAuthenticated() is authoritative */
        });
    }
    async isAuthenticated() {
        if (!this.page) {
            return false;
        }
        if (this.brief.postLoginSelector) {
            return this.page.locator(this.brief.postLoginSelector).first().isVisible();
        }
        if (this.brief.postLoginUrl) {
            return this.page.url().startsWith(this.brief.postLoginUrl);
        }
        if (this.brief.loginUrl) {
            try {
                const loginRef = new URL(this.brief.loginUrl);
                const loginHashRoute = loginRef.hash.replace(/^#\/?/, "").split("?")[0].toLowerCase();
                if (loginHashRoute.includes("login")) {
                    const curRef = new URL(this.page.url());
                    const curRoute = curRef.hash.replace(/^#\/?/, "").split("?")[0].toLowerCase();
                    if (curRoute === loginHashRoute || curRoute.startsWith(`${loginHashRoute}/`)) {
                        return false;
                    }
                }
            }
            catch {
                /* ignore malformed loginUrl */
            }
        }
        const currentUrl = this.page.url().toLowerCase();
        if (this.brief.loginUrl && currentUrl.startsWith(this.brief.loginUrl.toLowerCase())) {
            return false;
        }
        return this.authSatisfied || currentUrl !== this.brief.loginUrl?.toLowerCase();
    }
    assertAllowedUrl(url) {
        const origin = new URL(url).origin;
        if (!this.allowedOrigins.has(origin)) {
            throw new Error(`Blocked cross-origin navigation to ${url}`);
        }
    }
}
