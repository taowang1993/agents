---
name: interview
description: Clarify user intent in ordinary chat before planning or coding when different interpretations would materially change goals, scope, behavior, constraints, or success criteria. Use for broader uncertainty or explicit interview, grill, stress-test, or raw-idea refinement requests. Ask one focused question at a time and stop when consequential uncertainty is resolved.
---

# Clarify User Intent

Resolve the uncertainty that would change the work, without turning clarification into a ritual. Ask in ordinary chat; do not require an interactive question tool, selection interface, or fixed response format.

## Choose the Smallest Useful Clarification

- Use this process for broader uncertainty about the user's outcome, audience, scope, constraints, terminology, or success criteria, or when explicitly asked to interview or stress-test an idea.
- Ask directly for a single missing detail; skip a full interview.
- Proceed with clear, self-contained requests and routine, reversible implementation choices. Do not invent questions just because several technical approaches exist.
- Clarify during an explanation or review only when different interpretations would materially change the answer; otherwise answer directly.

## Clarification Loop

1. **Read before asking.** Inspect relevant files, documentation, and earlier decisions. Resolve factual questions from those sources instead of making the user repeat information. For code changes, identify an existing place for the change before asking the user about a trade-off.
2. **Identify the consequential gap.** State your current interpretation briefly and name the missing decision. Focus on the next uncertainty that would materially change the work, not a checklist of every possible unknown.
3. **Ask one focused question in chat.** Use plain, non-technical language. Offer a tentative interpretation or recommendation when it helps the user respond, and make it easy to correct. Explain meaningful trade-offs briefly; do not force multiple-choice answers or bundle dependent questions.
4. **Wait for the reply.** Pause the planning or implementation that depends on this answer. Treat silence, cancellation, or an unanswered question as unresolved, not permission to proceed.
5. **Update your understanding.** Incorporate corrections and preserve agreed meanings and constraints. Ask another question only if a remaining uncertainty would still materially change the work.

If repeated questions are not narrowing the uncertainty, explain the specific gap and ask whether to reframe or pause. Do not keep interviewing without progress.

## Stop and Proceed

Stop when the uncertainty that would change the work has been resolved by the user's answer or explicit delegation. Do not use confidence percentages, a required question count, or a prediction test as the stop condition.

- Accept a clear answer or normal confirmation such as "sounds good" or "sure, do it" when it refers to a concrete proposal. Ask again only if the proposal or reply remains materially ambiguous.
- Respect explicit delegation such as "your call" within its stated boundaries. Choose the smallest reversible approach, state relevant assumptions, and proceed. Do not expand that delegation into unrelated, destructive, or otherwise unapproved actions.
- For a broader interview, briefly restate the agreed outcome, important constraints, and what is out of scope. Ask for confirmation only if the restatement introduces a new assumption or leaves a consequential gap.
- For one clarified detail, acknowledge it and continue without a separate confirmation round.
- Reopen a settled decision only when new evidence creates material uncertainty.

When explicitly asked to refine or stress-test an idea, confirm its intent before recommending directions. Ground your suggestions in the agreed goal and constraints, and prefer the smallest useful scope. Save an intent document or idea brief only when the user asks or approves.

## When the User Is Unavailable

In unattended work, report unresolved consequential ambiguity as a blocker rather than waiting indefinitely or inventing intent. Proceed only if prior instructions already delegate that decision; stay within that delegation and state your assumptions.

## Examples

**Broad Ambiguity**

User: "Build me a dashboard for our metrics."

Reply: "I think you want an at-a-glance view of your key metrics. What decision should this dashboard help you make?"

Wait, then use the answer to narrow the next question or proceed.

**One Missing Detail**

User: "Export the report."

After checking whether a format is already specified, ask: "Would you like a spreadsheet or a document you can read and print?"

If the user chooses a spreadsheet, proceed without starting a full interview.

**Clear Request**

User: "Rename the Save button to Save Changes."

Make the requested change; do not ask for the audience, motivation, or success criteria.

**Confirmation or Delegation**

After proposing a concrete, bounded approach, accept "sounds good" as confirmation or "your call" as delegation within that scope. State the next step and proceed.

## Final Check

- Check that you read available context before asking.
- Check that each question resolves a gap that would materially change the work.
- Check that you paused dependent work until the answer or explicit delegation arrived.
- Check that you preserved the user's constraints and stopped once the consequential uncertainty was resolved.
