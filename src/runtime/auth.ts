import type { CrawlBrief } from "../types.js";
import type {
  LoginFieldCandidate,
  LoginFillStep,
  PlannerProvider,
} from "../agent/provider.js";

export type { LoginFieldCandidate, LoginFillStep };

interface CredentialFieldCandidate extends LoginFieldCandidate {}

interface LoginPlanStep {
  selector: string;
  value: string;
}

export type PageWithEvaluate = {
  evaluate<T>(pageFunction: () => T): Promise<T>;
  url(): string;
  waitForTimeout(ms: number): Promise<void>;
};

function normalize(value: string | undefined): string {
  return (value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function scoreCandidate(
  candidate: CredentialFieldCandidate,
  credentialKey: string,
  credentialValue: string,
): number {
  const key = normalize(credentialKey);
  const haystack = [
    candidate.selector,
    candidate.name,
    candidate.placeholder,
    candidate.label,
    candidate.type,
  ]
    .map(normalize)
    .join(" ");

  let score = 0;

  if (key.includes("password") && candidate.type === "password") {
    score += 10;
  }

  if (key.includes("email") && candidate.type === "email") {
    score += 8;
  }

  if (haystack.includes(key)) {
    score += 8;
  }

  if (key.includes("user") && haystack.includes("username")) {
    score += 7;
  }

  if (key.includes("email") && haystack.includes("email")) {
    score += 7;
  }

  if (
    credentialValue.includes("@") &&
    (candidate.type === "email" || haystack.includes("email"))
  ) {
    score += 5;
  }

  if (candidate.tagName === "textarea") {
    score -= 2;
  }

  return score;
}

export async function gatherLoginFieldCandidates(
  page: PageWithEvaluate,
): Promise<LoginFieldCandidate[]> {
  return page.evaluate(() => {
    function cssPath(element: Element): string {
      if ((element as HTMLElement).id) {
        return `#${CSS.escape((element as HTMLElement).id)}`;
      }

      const parts: string[] = [];
      let current: Element | null = element;

      while (current && current.nodeType === Node.ELEMENT_NODE) {
        const tagName = current.tagName.toLowerCase();
        const parent: Element | null = current.parentElement;
        if (!parent) {
          parts.unshift(tagName);
          break;
        }

        const siblings = Array.from(parent.children as HTMLCollectionOf<Element>).filter(
          (child) => child.tagName === current?.tagName,
        );
        const index = siblings.indexOf(current) + 1;
        parts.unshift(`${tagName}:nth-of-type(${index})`);
        current = parent;
      }

      return parts.join(" > ");
    }

    function isLikelyVisible(el: Element): boolean {
      if (!(el instanceof HTMLElement)) {
        return false;
      }
      const t = (el.getAttribute("type") || "").toLowerCase();
      if (t === "hidden" || t === "submit" || t === "button") {
        return false;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width < 2 && rect.height < 2) {
        return false;
      }
      const style = window.getComputedStyle(el);
      if (style.visibility === "hidden" || style.display === "none" || style.opacity === "0") {
        return false;
      }
      return true;
    }

    return Array.from(document.querySelectorAll("input, textarea, select"))
      .filter(isLikelyVisible)
      .map((element) => {
        const field = element as HTMLElement;
        const id = field.getAttribute("id");
        const label = id
          ? (document.querySelector(`label[for="${CSS.escape(id)}"]`) as HTMLElement | null)
              ?.innerText ?? ""
          : field.closest("label")?.textContent ?? "";

        return {
          selector: cssPath(element),
          tagName: element.tagName.toLowerCase(),
          type: field.getAttribute("type") ?? undefined,
          name: field.getAttribute("name") ?? undefined,
          placeholder: field.getAttribute("placeholder") ?? undefined,
          label: label.replace(/\s+/g, " ").trim(),
        };
      });
  });
}

export function buildLoginPlanFromHeuristic(
  candidates: LoginFieldCandidate[],
  credentials: Record<string, string>,
): LoginPlanStep[] {
  const assignments = new Map<string, LoginPlanStep>();
  const steps: LoginPlanStep[] = [];

  for (const [credentialKey, credentialValue] of Object.entries(credentials)) {
    const rankedCandidates = [...candidates]
      .map((candidate) => ({
        candidate,
        score: scoreCandidate(candidate, credentialKey, credentialValue),
      }))
      .sort((left, right) => right.score - left.score);

    const bestCandidate = rankedCandidates.find(
      (entry) =>
        entry.score > 0 && !assignments.has(entry.candidate.selector),
    )?.candidate;

    if (!bestCandidate) {
      continue;
    }

    assignments.set(bestCandidate.selector, {
      selector: bestCandidate.selector,
      value: credentialValue,
    });
  }

  for (const step of assignments.values()) {
    steps.push(step);
  }

  return steps;
}

function allowedSelectorSet(candidates: LoginFieldCandidate[]): Set<string> {
  return new Set(candidates.map((c) => c.selector));
}

export function validateLoginFillsAgainstFields(
  fills: LoginFillStep[],
  candidates: LoginFieldCandidate[],
): LoginPlanStep[] {
  const allow = allowedSelectorSet(candidates);
  const out: LoginPlanStep[] = [];
  const seen = new Set<string>();
  for (const fill of fills) {
    if (!fill.selector || typeof fill.value !== "string") {
      continue;
    }
    if (!allow.has(fill.selector) || seen.has(fill.selector)) {
      continue;
    }
    seen.add(fill.selector);
    out.push({ selector: fill.selector, value: fill.value });
  }
  return out;
}

export async function resolveLoginPlan(
  page: PageWithEvaluate,
  brief: CrawlBrief,
  planner?: PlannerProvider,
): Promise<LoginPlanStep[]> {
  await page.waitForTimeout(1500);
  let candidates = await gatherLoginFieldCandidates(page);
  if (candidates.length === 0) {
    await page.waitForTimeout(2500);
    candidates = await gatherLoginFieldCandidates(page);
  }

  const prompt = brief.credentialsPrompt?.trim();
  if (prompt) {
    if (!planner) {
      throw new Error("A credentials prompt requires an LLM login planner.");
    }
    const fromModel = await planner.planLoginFill({
      credentialsPrompt: prompt,
      applicationDescription: brief.applicationDescription,
      loginPageUrl: page.url(),
      fields: candidates,
    });
    const valid = validateLoginFillsAgainstFields(fromModel, candidates);
    if (valid.length > 0) {
      return valid;
    }
  }

  if (Object.keys(brief.credentials).length > 0) {
    return buildLoginPlanFromHeuristic(candidates, brief.credentials);
  }

  return [];
}

/** @deprecated Prefer resolveLoginPlan + gatherLoginFieldCandidates */
export async function buildLoginPlan(
  page: PageWithEvaluate,
  brief: CrawlBrief,
): Promise<LoginPlanStep[]> {
  const candidates = await gatherLoginFieldCandidates(page);
  return buildLoginPlanFromHeuristic(candidates, brief.credentials);
}
