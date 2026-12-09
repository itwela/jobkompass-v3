/**
 * Cheap extras from the Futran skills-only fix:
 * - Pinecone is written "Vector databases (Pinecone)" (not "Pinecone, RAG, vector databases");
 * - "Generative AI RAG/search" (a prompt example the Futran posting never uses) stays off the page;
 * - LaTeX keeps "OpenAI", "scikit-learn" and other tool names whole at a line end.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { VECTOR_DB_PHRASE, vectorDatabasesPhrase, withoutPromptExamples } from "../lib/resume/skillPhrasing";
import { escapeLatex, escapeLatexBody, keepTechWordsWhole } from "../lib/resume/types";
import { generateResumeLatex } from "../lib/resume/generators";
import { checkNoInventedExperience } from "./no-invented-experience/checker";

const base = JSON.parse(fs.readFileSync(path.join(__dirname, "../lib/resume/fixtures/siri-fde/base.json"), "utf8")).content;
const FUTRAN_POSTING = "Hands-on experience with ML frameworks (TensorFlow, PyTorch, scikit-learn) and/or LLM/GenAI tooling (LangChain, RAG, prompt engineering, vector databases).";

describe("Vector databases (Pinecone)", () => {
  const withData = (line: string) => ({ ...structuredClone(base), skills: { technical: ["Languages: Python", line], additional: [] } });

  it("v2b's Data line", () => {
    const out = vectorDatabasesPhrase(withData("Data: PostgreSQL, DynamoDB, Pinecone, RAG, vector databases"), base);
    expect(out.skills.technical[1]).toBe(`Data: PostgreSQL, DynamoDB, ${VECTOR_DB_PHRASE}, RAG`);
  });
  it("the master's own line: 'RAG / vector search' keeps RAG", () => {
    const out = vectorDatabasesPhrase(withData("Data: PostgreSQL, DynamoDB, Pinecone, RAG / vector search"), base);
    expect(out.skills.technical[1]).toBe(`Data: PostgreSQL, DynamoDB, ${VECTOR_DB_PHRASE}, RAG`);
  });
  it("a vector item in another line goes; the phrase appears once", () => {
    const r = withData("Data: PostgreSQL, Pinecone");
    r.skills.technical.push("AI & Agents: LangChain, vector databases, RAG");
    const out = vectorDatabasesPhrase(r, base);
    expect(out.skills.technical).toEqual(["Languages: Python", `Data: PostgreSQL, ${VECTOR_DB_PHRASE}`, "AI & Agents: LangChain, RAG"]);
  });
  it("no Pinecone on the base resume: nothing changes", () => {
    const noPine = structuredClone(base);
    noPine.skills.technical = noPine.skills.technical.map((l: string) => l.replace("Pinecone, ", ""));
    const r = withData("Data: PostgreSQL, vector databases");
    expect(vectorDatabasesPhrase(r, noPine)).toEqual(r);
  });
  it("the phrase passes the fact checker against the base", () => {
    const out = vectorDatabasesPhrase(withData("Data: PostgreSQL, DynamoDB, Pinecone, RAG / vector search"), base);
    expect(checkNoInventedExperience(base, out)).toEqual([]);
  });
});

describe("prompt-example concept phrases the posting never uses", () => {
  it("'Generative AI RAG/search' goes from skills and the summary for Futran", () => {
    const r = structuredClone(base);
    r.skills.technical = ["AI & Agents: LLM, Generative AI RAG/search, LangChain", "Data: PostgreSQL, RAG, Generative AI RAG/search"];
    r.personalInfo.summary = "AI engineer who ships production LLM applications with Python, LangChain, Generative AI RAG/search, vector databases, and Amazon Bedrock.";
    const out = withoutPromptExamples(r, FUTRAN_POSTING);
    expect(out.skills.technical).toEqual(["AI & Agents: LLM, LangChain", "Data: PostgreSQL, RAG"]);
    expect(out.personalInfo.summary).toBe("AI engineer who ships production LLM applications with Python, LangChain, vector databases, and Amazon Bedrock.");
  });
  it("stays when the posting uses it (the Siri posting did)", () => {
    const r = structuredClone(base);
    r.skills.technical = ["AI & Agents: Generative AI RAG/search, LangChain"];
    expect(withoutPromptExamples(r, "Experience with Generative AI RAG/search and agents").skills.technical).toEqual(r.skills.technical);
  });
});

describe("LaTeX: tool names stay whole at a line end", () => {
  it("wraps mixed-case and short hyphenated names, never a command", () => {
    expect(keepTechWordsWhole(escapeLatex("Used OpenAI, PyTorch and scikit-learn & pdf-lib"))).toBe(
      "Used \\mbox{OpenAI}, \\mbox{PyTorch} and \\mbox{scikit-learn} \\& \\mbox{pdf-lib}",
    );
    expect(escapeLatexBody("50% faster → C:\\path")).toBe(escapeLatex("50% faster → C:\\path"));
    expect(escapeLatexBody("a retrieval-augmented-generation pipeline")).toBe("a retrieval-augmented-generation pipeline");
    expect(escapeLatexBody("TensorFlow/PyTorch")).toBe("\\mbox{TensorFlow}/\\mbox{PyTorch}");
  });

  for (const template of ["mar", "jake", "joseph"]) {
    it(`${template}: body copy protected, links untouched`, () => {
      const r = structuredClone(base);
      r.personalInfo.github = "github.com/SomeUser-Name";
      r.personalInfo.summary = "Ships OpenAI and scikit-learn work.";
      r.skills.technical = ["AI & Agents: OpenAI, TensorFlow, scikit-learn"];
      r.experience[0].details = ["Built pipelines with OpenAI and scikit-learn"];
      const tex = generateResumeLatex(r, template);
      expect(tex).toContain("\\mbox{OpenAI}");
      expect(tex).toContain("\\mbox{scikit-learn}");
      expect(tex).not.toMatch(/href\{[^}]*\\mbox/);
      expect(tex).toContain("github.com/SomeUser-Name");
    });
  }
});

describe("summary: a plural skill phrase is not an employer", () => {
  const opts = { applicationTarget: { company: "Futran Solutions (healthcare end client undisclosed)", role: "AI Engineer - Healthcare Domain (Remote)" } };
  it("the #35 Futran writer's first sentence ('… and REST APIs') passes against a resume with 'REST API design'", () => {
    const out = structuredClone(base);
    out.personalInfo.summary =
      "AI Engineer who embeds with clients and ships production LLM applications end to end on AWS, working in Python, Java, SQL, LangChain, RAG and REST APIs.";
    expect(checkNoInventedExperience(base, out, opts)).toEqual([]);
  });
  it("a plural of a name the resume does not have is still an employer claim", () => {
    const out = structuredClone(base);
    out.personalInfo.summary = "Engineer who shipped work with Acme Systems and Python.";
    expect(checkNoInventedExperience(base, out, opts).map((v) => v.kind)).toContain("employer");
  });
});
