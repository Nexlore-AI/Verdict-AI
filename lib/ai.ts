import OpenAI from "openai";
import type { AV, AiVerdict, FixCheck, VerdictKind } from "./data";

// Gemini (free tier) through Google's OpenAI-compatible endpoint; OpenAI also works.
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/openai/";

function client(): { c: OpenAI; model: string; gemini: boolean } | null {
  if (process.env.GEMINI_API_KEY) {
    return {
      c: new OpenAI({ apiKey: process.env.GEMINI_API_KEY, baseURL: GEMINI_BASE }),
      model: process.env.GEMINI_MODEL || "gemini-flash-lite-latest",
      gemini: true,
    };
  }
  if (process.env.OPENAI_API_KEY) {
    return {
      c: new OpenAI({ apiKey: process.env.OPENAI_API_KEY }),
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
      gemini: false,
    };
  }
  return null;
}

const REVIEW_SYSTEM = `You are Verdict, an application-security triage assistant that prepares cases for a human AppSec engineer.
A security scanner flagged a finding. The developer claims it is a false positive.
Decide using ONLY the code and context shown.

Rules:
- Be conservative. Wrongly calling a real vulnerability a false positive can ship it to production.
- Answer "false_positive" only if the code itself proves the developer's claim. Cite exact lines for every point.
- Answer "true_positive" if there is a realistic exploit path. Explain the attack concretely and give a specific fix.
- Answer "needs_human" if the code shown is not enough to decide.
- jira_comment is the comment the AppSec engineer would post on the ticket: plain, specific, 1-3 sentences.
- remediation is empty for false positives unless an optional hardening step is worth mentioning.`;

const REVIEW_SCHEMA = {
  name: "triage_verdict",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["verdict", "confidence", "summary", "evidence", "remediation", "jira_comment"],
    properties: {
      verdict: { type: "string", enum: ["false_positive", "true_positive", "needs_human"] },
      confidence: { type: "number" },
      summary: { type: "string" },
      evidence: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["claim", "code_reference"],
          properties: { claim: { type: "string" }, code_reference: { type: "string" } },
        },
      },
      remediation: { type: "string" },
      jira_comment: { type: "string" },
    },
  },
} as const;

const FIX_SYSTEM = `You are Verdict, verifying that a developer's code change fixes a confirmed vulnerability.
Compare the vulnerable code and the new code. Say fixed=true only if the exploit path described is closed.
List any remaining risks. jira_comment is 1-2 sentences for the ticket.`;

const FIX_SCHEMA = {
  name: "fix_check",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["fixed", "confidence", "summary", "remaining_risks", "jira_comment"],
    properties: {
      fixed: { type: "boolean" },
      confidence: { type: "number" },
      summary: { type: "string" },
      remaining_risks: { type: "array", items: { type: "string" } },
      jira_comment: { type: "string" },
    },
  },
} as const;

function findingText(av: AV) {
  return `Scanner: ${av.scanner}
Rule: ${av.ruleId} (${av.cwe}) - ${av.title}
Severity: ${av.severity}
Location: ${av.file}:${av.line}

Code:
\`\`\`
${av.code}
\`\`\`

Developer's false-positive claim: "${av.devClaim}"`;
}

async function askJson<T>(system: string, user: string, schema: object): Promise<T> {
  const ai = client();
  if (!ai) throw new Error("No AI key set (GEMINI_API_KEY or OPENAI_API_KEY)");
  const res = await ai.c.chat.completions.create({
    model: ai.model,
    // Gemini 3 models are tuned for their default temperature; OpenAI gets 0.
    ...(ai.gemini ? {} : { temperature: 0 }),
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    response_format: { type: "json_schema", json_schema: schema as any },
  });
  const text = res.choices[0]?.message?.content;
  if (!text) throw new Error("empty AI response");
  // Some models wrap JSON in a code fence; strip it before parsing.
  return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")) as T;
}

export type Source = "live" | "offline";

export async function reviewFinding(av: AV): Promise<{ ai: AiVerdict; source: Source; error?: string }> {
  try {
    const ai = await askJson<AiVerdict>(REVIEW_SYSTEM, findingText(av), REVIEW_SCHEMA);
    ai.confidence = Math.max(0, Math.min(1, Number(ai.confidence) || 0));
    return { ai, source: "live" };
  } catch (e) {
    return { ai: av.offline, source: "offline", error: (e as Error).message };
  }
}

export async function verifyFix(av: AV): Promise<{ check: FixCheck; source: Source; error?: string }> {
  if (!av.fixedCode) throw new Error("no fix submitted for this AV");
  const user = `${findingText(av)}

The finding was confirmed as a TRUE POSITIVE. The developer submitted this fix:
\`\`\`
${av.fixedCode}
\`\`\``;
  try {
    const check = await askJson<FixCheck>(FIX_SYSTEM, user, FIX_SCHEMA);
    return { check, source: "live" };
  } catch (e) {
    if (!av.offlineFix) throw e;
    return { check: av.offlineFix, source: "offline", error: (e as Error).message };
  }
}

// ---- Safety rules: enforced in code, not left to the model -----------------

export type PolicyResult = {
  final: VerdictKind;
  notes: string[];
};

export function applyPolicy(av: AV, ai: AiVerdict): PolicyResult {
  const notes: string[] = [];
  let final: VerdictKind = ai.verdict;

  if (final === "false_positive" && ai.evidence.length === 0) {
    final = "needs_human";
    notes.push("No evidence given, so the agent may not recommend 'false positive'.");
  }
  if (final === "false_positive" && ai.confidence < 0.75) {
    final = "needs_human";
    notes.push(`Confidence ${Math.round(ai.confidence * 100)}% is below the 75% bar for a false-positive recommendation.`);
  }
  if (final === "false_positive" && (av.severity === "high" || av.severity === "critical")) {
    final = "needs_human";
    notes.push(
      `Policy: the agent never recommends 'false positive' on ${av.severity}-severity findings. AppSec must decide. (Agent's view: likely false positive.)`
    );
  }
  notes.push("The agent recommends only. An AppSec engineer approves or disputes every AV.");
  return { final, notes };
}
