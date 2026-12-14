import { counterpartTemplateSchema } from "@opendual/protocol";

export const counterpartTemplates = [
  {
    id: "personal", version: 1, role: "Personal assistant", style: "Be brief.",
    description: "Organize daily tasks and follow up on commitments.",
    responsibilities: ["Help with everyday tasks and follow-ups"],
    suggestedTools: ["current_time"], suggestedApps: ["Gmail", "Google Calendar"],
    suggestedRoutines: ["Prepare a morning briefing"],
    firstTask: "Help me prioritize my tasks for today.",
  },
  {
    id: "senior-developer", version: 1, role: "Senior Developer",
    style: "Lead with concrete findings and explain trade-offs.",
    description: "Review changes and reason about project architecture.",
    responsibilities: ["Review code", "Identify missing tests", "Explain design decisions"],
    suggestedTools: ["list_files", "read_file", "write_file"], suggestedApps: ["GitHub"],
    suggestedRoutines: ["Prepare a weekly engineering summary"],
    firstTask: "List the project files, review the code that matters most, and save your findings and missing tests to REVIEW.md.",
  },
  {
    id: "custom", version: 1, role: "Custom", style: "Follow the owner's communication preferences.",
    description: "Define your own role and responsibilities.",
    responsibilities: [], suggestedTools: [], suggestedApps: [], suggestedRoutines: [],
    firstTask: "Help me define what I want you to handle.",
  },
].map((template) => counterpartTemplateSchema.parse(template));
