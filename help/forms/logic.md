---
order: 5
menu: Logic
---

# Show different questions to different people

Rules change what people see, depending on what they answer. Press **Logic** at the top of a form to make one.

## Make a rule

1. Press **Add rule**.
2. After **If**, choose a question and the answer it's about.
3. After **Then**, choose what happens.
4. Press **Done**.

![A rule that shows a question to people who pick the early shift](../images/forms-logic-light.png)

A rule can:

- **Show, hide or require** questions.
- **Go to a page, or finish** the form.
- **Choose the ending** people see when they've finished.

Press **Add condition** to check more than one answer.

Rules about where to go, and which ending to show, run from top to bottom, and the first that fits is used. People can only be sent forward, never back to an earlier page.

Press the eye at the top to try your rules. The preview tells you what comes next, and why.

> [!NOTE]
> Anyone with the form's link could look up its rules. Don't keep secrets in them.

## Save where people came from

Under **Values from the link** in the **Logic** panel, add a name such as `source`. Then add it to the end of the link: `?source=newsletter`. It's saved with each response, and rules can use it. People see that it's sent.
