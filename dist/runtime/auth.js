function normalize(value) {
    return (value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
function scoreCandidate(candidate, credentialKey, credentialValue) {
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
    if (credentialValue.includes("@") &&
        (candidate.type === "email" || haystack.includes("email"))) {
        score += 5;
    }
    if (candidate.tagName === "textarea") {
        score -= 2;
    }
    return score;
}
export async function buildLoginPlan(page, brief) {
    const candidates = await page.evaluate(() => {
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
        return Array.from(document.querySelectorAll("input, textarea, select")).map((element) => {
            const field = element;
            const id = field.getAttribute("id");
            const label = id && document.querySelector(`label[for="${CSS.escape(id)}"]`)
                ? document.querySelector(`label[for="${CSS.escape(id)}"]`).innerText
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
    const assignments = new Map();
    const steps = [];
    for (const [credentialKey, credentialValue] of Object.entries(brief.credentials)) {
        const rankedCandidates = [...candidates]
            .map((candidate) => ({
            candidate,
            score: scoreCandidate(candidate, credentialKey, credentialValue),
        }))
            .sort((left, right) => right.score - left.score);
        const bestCandidate = rankedCandidates.find((entry) => entry.score > 0 && !assignments.has(entry.candidate.selector))?.candidate;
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
