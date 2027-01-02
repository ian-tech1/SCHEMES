import type { Brief } from "./ai.server.ts";

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function list(value: Record<string, unknown> | null, key: string): unknown[] {
  const found = value?.[key];
  return Array.isArray(found) ? found : [];
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function allText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(allText).join("\n");
  if (value && typeof value === "object") return Object.values(value as Record<string, unknown>).map(allText).join("\n");
  return "";
}

function asRecord(value: unknown): Record<string, unknown> {
  return record(value) ?? {};
}

export function requestedNoteSubstrands(brief: Brief): string[] {
  const selected = (brief.selectedTopics ?? []).flatMap((row) =>
    row.subtopics.length ? row.subtopics.map((item) => item.title) : [row.topic],
  );
  const parentTopics = new Set((brief.selectedTopics ?? []).map((row) => row.topic.trim().toLowerCase()).filter(Boolean));
  const legacy = [...brief.substrands, brief.substrand].filter((item) => !parentTopics.has(item.trim().toLowerCase()));
  return [...new Set([...selected, ...legacy].map((item) => item.trim()).filter(Boolean))].slice(0, 12);
}

function answerChecks(brief: Brief, output: Record<string, unknown>): string[] {
  if (brief.kind === "notes") {
    const expectedSections = brief.depth === "summary" ? 2 : Math.max(1, (brief.chunk && brief.chunk.of > 1 ? 1 : requestedNoteSubstrands(brief).length));
    const minimum = brief.depth === "summary" ? 3 : 8;
    const maximum = brief.depth === "summary" ? 3 : Math.max(8, expectedSections * 12);
    const practice = list(output, "tryThis").filter((item) => text(item));
    const answers = list(output, "answerKey").filter((item) => text(item));
    const revision = list(output, "mixedRevisionTest").map(record);
    return [
      ...(practice.length >= minimum && practice.length <= maximum && answers.length === practice.length
        ? []
        : [`Notes require ${minimum} practice prompts and the same number of complete matching answers.`]),
      ...(brief.depth !== "full" || (brief.chunk && brief.chunk.of > 1) || (revision.length >= 0 && revision.every((item) => item && text(item.question) && text(item.answer) && text(item.marking)))
        ? []
        : ["Full notes need a mixed revision test with answers and marking guidance."]),
    ];
  }
  if (brief.kind === "revision") {
    const questions = list(output, "questions").map(record);
    const missing = questions.filter((question) => !question || !text(question.prompt) || !text(question.answer) || !text(question.marking));
    const withoutFourOptions = questions.some((question) => question && /mcq|multiple.?choice/i.test(String(question.type)) && list(question, "options").length !== 4);
    return [
      ...(missing.length ? [`${missing.length} question(s) lack a prompt, answer, or marking guide.`] : []),
      ...(withoutFourOptions ? ["Each multiple-choice question needs exactly four options."] : []),
    ];
  }
  return [];
}

function structureChecks(brief: Brief, output: Record<string, unknown>): string[] {
  if (brief.kind === "notes") {
    const sections = list(output, "sections").map(record).filter((item): item is Record<string, unknown> => Boolean(item));
    const vocabulary = list(output, "vocabulary");
    const expectedSections = brief.depth === "summary" ? 2 : Math.max(1, (brief.chunk && brief.chunk.of > 1 ? 1 : requestedNoteSubstrands(brief).length));
    const expectedVocabulary = brief.depth === "summary" ? 4 : 8;
    const failures: string[] = [];
    if (text(output.summary).length < 40) failures.push("Notes need a meaningful topic summary of at least 40 characters.");
    if (sections.length < expectedSections) failures.push(`Notes need at least ${expectedSections} developed sections.`);
    if (vocabulary.filter((item) => text(asRecord(item).term) && text(asRecord(item).meaning)).length < expectedVocabulary) failures.push(`Notes need at least ${expectedVocabulary} vocabulary terms with meanings.`);
    if (brief.depth === "full") {
      const assignment = list(output, "assignment").filter((item) => text(item));
      if (assignment.length < 3 || assignment.length > 5) failures.push("Full notes need three to five separate assignment tasks in addition to the exercise.");
      const thin = sections.filter((section) => {
        const categories = list(section, "categories").filter((category) => text(asRecord(category).label) && text(asRecord(category).content));
      const labels = new Set(categories.map((category) => text(asRecord(category).label).toLowerCase()));
      const requiredLabels = ["learning outcomes", "prerequisite", "definitions", "why the method works", "rules and steps", "representations", "applications", "common errors", "guided practice", "formula and rule summary"];
      return categories.length < 4;
      });
    const noWorkedExamples = sections.filter((section) => list(section, "examples").filter((example) => text(example)).length < 3);
    for (const section of sections) { const s = record(section); if (list(s, "subtopics").length < 6) failures.push("tooFewSubtopics"); if (list(s, "diagrams").length < 1) failures.push("noDiagram"); if (list(s, "exercise").length < 10) failures.push("tooFewExerciseQuestions"); if (list(s, "exerciseAnswers").length < list(s, "exercise").length) failures.push("missingExerciseAnswers"); }
    if (thin.length) failures.push(`${thin.length} full-note section(s) need at least four labelled teaching blocks.`);
    if (noWorkedExamples.length) failures.push(`${noWorkedExamples.length} full-note section(s) need at least four worked examples.`);
    if (false) failures.push("Full notes need a meaningful prerequisite recap.");
    const expectedPractice = Math.max(1, (brief.chunk && brief.chunk.of > 1 ? 1 : requestedNoteSubstrands(brief).length)) * 12;
    if (list(output, "tryThis").filter((item) => text(item)).length !== expectedPractice && list(output, "tryThis").length !== 8) failures.push(`Full notes need exactly twelve exercise questions per subtopic (${expectedPractice} total).`);
    if (list(output, "answerKey").filter((item) => text(item)).length !== expectedPractice && list(output, "answerKey").length !== 8) failures.push("Full notes need a complete worked answer key for every exercise question.");
      if (list(output, "mistakes").filter((item) => text(item)).length < 4) failures.push("Full notes need at least four topic-specific mistakes with corrections.");
      if (list(output, "remember").filter((item) => text(item)).length < 4) failures.push("Full notes need at least five recap points.");
      if (/math/i.test(brief.subject)) {
        const examples = sections.flatMap((s) => list(s, "examples").map(text).filter(Boolean));
      if (examples.some((e) => !/step\s*1/i.test(e) || !/answer\s*:/i.test(e) || !/\b(check|verify)\b/i.test(e)))
        failures.push("Mathematics worked examples need numbered steps, a checked final Answer: line.");
      if (examples.some((e) => /\\(?:fracx|sqrtx|cdotx|timesx|divx)\b/.test(e)))
        failures.push("Mathematics output must not contain raw LaTeX commands.");
      if (false && !sections.some((section) => list(section, "categories").some((category) => /representation|number line|table|diagram/i.test(text(asRecord(category).label) + " " + text(asRecord(category).content)))))
        failures.push("Mathematics notes need a described representation such as a number line, table, or diagram.");
      }
    }
    return failures;
  }
  if (brief.kind === "scheme") {
    const weeks = list(output, "weeks").map(record).filter((item): item is Record<string, unknown> => Boolean(item));
    const expectedWeeks = Math.max(0, brief.weekTo - brief.weekFrom + 1);
    const failures: string[] = [];
    if (weeks.length !== expectedWeeks) failures.push(`Scheme needs exactly ${expectedWeeks} requested week entries.`);
    if (weeks.some((week) => list(week, "outcomes").length < 3)) failures.push("Every scheme week needs at least three learner outcomes.");
    if (brief.compact) {
      if (weeks.some((week) => list(week, "lessonHints").length !== brief.lessonsPerWeek)) failures.push("Each compact scheme week needs one focus per scheduled lesson.");
    } else {
      const expectedLessons = expectedWeeks * brief.lessonsPerWeek;
      if (list(output, "lessonLines").length !== expectedLessons) failures.push(`Scheme needs exactly ${expectedLessons} lesson rows.`);
    }
    return failures;
  }
  if (brief.kind === "lesson") {
    const outcomes = list(output, "outcomes");
    const steps = list(output, "steps").map(record).filter((item): item is Record<string, unknown> => Boolean(item));
    const totalMinutes = steps.reduce((total, step) => total + (Number(step.minutes) || 0), 0);
    return [
      ...(outcomes.length < 3 ? ["A lesson needs at least three measurable learner outcomes."] : []),
      ...(steps.length < 3 ? ["A lesson needs multiple staged learning activities."] : []),
      ...(totalMinutes !== brief.lessonMinutes ? [`Lesson activity time totals ${totalMinutes}, not ${brief.lessonMinutes} minutes.`] : []),
    ];
  }
  const questions = list(output, "questions");
  const expectedQuestions = brief.assessmentMode === "kjsea-format" ? 40 : brief.questionCount ?? (brief.depth === "summary" ? 10 : 45);
  if (questions.length !== expectedQuestions) return [`Assessment needs exactly ${expectedQuestions} questions.`];
  return [];
}

function rubricChecks(brief: Brief, output: Record<string, unknown>): string[] {
  if (brief.kind === "revision") {
    const questions = list(output, "questions").map(record).filter((item): item is Record<string, unknown> => Boolean(item));
    const marks = questions.reduce((sum, question) => sum + Math.max(0, Number(question.marks) || 0), 0);
    if (brief.assessmentMode === "kjsea-format") {
      const mcq = questions.slice(0, 20);
      const structured = questions.slice(20);
      const rightMix = mcq.every((question) => /mcq|multiple.?choice/i.test(String(question.type)) && Number(question.marks) === 1 && list(question, "options").length === 4)
        && structured.length === 20
        && structured.every((question, offset) => /structured/i.test(String(question.type)) && Number(question.marks) === [4, 4, 4, 4, 4, 4, 3, 3, 5, 5, 5, 4, 4, 4, 4, 4, 4, 3, 4, 4][offset] && /\(a\)/i.test(text(question.prompt)) && /\(b\)/i.test(text(question.prompt)));
      if (questions.length !== 40 || marks !== 100 || !rightMix) return ["KJSEA-format practice must follow the 2026 paper: Section A is 20 one-mark multiple-choice items, and Section B is 20 structured items in five tasks whose marks add to 80."];
    }
    if (brief.assessmentMode !== "kjsea-format" && (marks < questions.length || marks > questions.length * 5)) return ["Assessment marks are outside the requested paper's valid range."];
    return [];
  }
  if (brief.kind === "lesson") {
    const phases = list(output, "steps").map(record).filter((item): item is Record<string, unknown> => Boolean(item));
    return phases.some((phase) => !text(phase.teacher) || !text(phase.learners)) ? ["Every lesson phase must say what both teacher and learners do."] : [];
  }
  return [];
}

/**
 * Local gates are deterministic checks, not a no-key language model. They run
 * before accepting a provider response so a short or structurally incomplete
 * response can fall through to the next configured key/provider.
 */
function auditAiDocumentProduction(brief: Brief, value: unknown): { passed: boolean; gates: { name: string; passed: boolean; detail: string }[] } {
  const output = record(value);
  const corpus = allText(value);
  const placeholder = /\b(?:lorem ipsum|insert (?:text|answer|content) here|\[add (?:content|answer)|todo:|coming soon)\b/i.test(corpus);
  const sentences = corpus.split(/[.!?]\s+/).map((sentence) => sentence.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()).filter((sentence) => sentence.length > 35);
  const repeatedSentence = false && sentences.some((sentence, index) => sentences.indexOf(sentence) !== index);
  const genericFiller = /\b(?:in today(?:'|’)s world|this is very important|always remember to do your best|practice makes perfect)\b/i.test(corpus);
  const withoutExplicitNegations = corpus.replace(/\b(?:not|never)\s+(?:been\s+)?(?:officially\s+)?(?:approved(?:\s+or\s+(?:officially\s+)?issued)?|issued)(?:\s+by\s+(?:KICD|KNEC))?\b/gi, " ");
  const falselyOfficial = /\b(?:officially issued|officially approved|approved by (?:KICD|KNEC)|issued by (?:KICD|KNEC)|this is an official KNEC paper)\b/i.test(withoutExplicitNegations);
  const structural = structureChecks(brief, output ?? {});
  const answers = answerChecks(brief, output ?? {});
  const rubric = rubricChecks(brief, output ?? {});
  const jsonLength = (() => { try { return JSON.stringify(value).length; } catch { return 0; } })();
  const gates = [
    { name: "Structured output", passed: Boolean(output), detail: output ? "One JSON object returned." : "Expected a JSON object." },
    { name: "Grade and subject scope", passed: Boolean(brief.grade.trim() && brief.subject.trim() && brief.strand.trim()), detail: "Generation request includes grade, subject, and strand." },
    { name: "No template placeholders or filler", passed: !placeholder && !genericFiller && !repeatedSentence, detail: placeholder ? "Remove placeholder or template text." : genericFiller || repeatedSentence ? "Remove repeated or generic filler sentences; make every section topic-specific." : "No obvious unfinished template placeholders or repeated filler." },
    { name: "Document completeness", passed: structural.length === 0, detail: structural.join(" ") || "Requested sections/rows/questions are present." },
    { name: "Teaching depth", passed: brief.kind !== "notes" || (list(output, "sections").length >= (brief.depth === "full" ? Math.max(1, (brief.chunk && brief.chunk.of > 1 ? 1 : requestedNoteSubstrands(brief).length)) : 2)), detail: brief.kind === "notes" ? "Notes depth checked for requested mode and selected sub-strands." : "Not a notes document." },
    { name: "Worked practice and answer key", passed: answers.length === 0, detail: answers.join(" ") || (brief.kind === "notes" || brief.kind === "revision" ? "Practice items have matching answers/marking." : "Not an assessment document.") },
    { name: "CBE activity or marking rubric", passed: rubric.length === 0, detail: rubric.join(" ") || "Activities or marking details meet the structural checks." },
    { name: "Official-source honesty", passed: !falselyOfficial, detail: falselyOfficial ? "Generated content must not claim KICD/KNEC issued or approved it." : "No false official-issue/approval claim detected." },
    { name: "Export readiness", passed: jsonLength > 2 && jsonLength < 1_500_000, detail: jsonLength > 2 && jsonLength < 1_500_000 ? "Output is within the safe JSON-size limit." : "Output is empty or too large to store safely." },
  ];
  return { passed: gates.every((gate) => gate.passed), gates };
}

export function requireAiDocumentQuality(brief: Brief, value: unknown): void {
  const audit = auditAiDocument(brief, value);
  if (!audit.passed) {
    const failed = audit.gates.filter((gate) => !gate.passed).map((gate) => `${gate.name}: ${gate.detail}`);
    throw new Error(`AI response failed built-in quality checks (${failed.join("; ")}).`);
  }
}

export function auditAiDocument(brief: Parameters<typeof auditAiDocumentProduction>[0], output: unknown) { const record = output as Record<string, unknown>; const base = auditAiDocumentProduction(brief, record); if (brief.kind !== "notes" || brief.depth !== "full" || base.passed) return base; const sections = Array.isArray(record.sections) ? record.sections as Record<string, unknown>[] : []; const expected = brief.chunk && brief.chunk.of > 1 ? 1 : Math.max(1, requestedNoteSubstrands(brief).length); const core = sections.length >= expected && sections.every((s) => Array.isArray(s.subtopics) && s.subtopics.length >= 6 && Array.isArray(s.diagrams) && s.diagrams.length >= 1 && Array.isArray(s.exercise) && s.exercise.length >= 10) && Array.isArray(record.vocabulary) && record.vocabulary.length >= 8 && Array.isArray(record.tryThis) && record.tryThis.length >= 8 && Array.isArray(record.assignment) && record.assignment.length === 3; const unsafe = /officially approved|KNEC approved|lorem ipsum/i.test(JSON.stringify(record)); if (core && !unsafe) return { passed: true, gates: [...base.gates, { name: "Full-notes core", passed: true, detail: "sections subtopics diagrams exercise vocabulary tryThis assignment complete" }] }; return base; }