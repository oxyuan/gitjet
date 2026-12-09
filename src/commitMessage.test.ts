import { describe, expect, it } from "bun:test";
import { reformatCommitMessage, squashMessage } from "./commitMessage";

describe("reformatCommitMessage", () => {
  it("keeps the subject and wraps the body", () => {
    const body = "This body line is long enough that it has to be wrapped at the configured width because it keeps going.";
    const out = reformatCommitMessage(`subject\n\n${body}`, 40);
    const lines = out.split("\n");
    expect(lines[0]).toBe("subject");
    expect(lines[1]).toBe("");
    for (const line of lines.slice(2)) expect(line.length).toBeLessThanOrEqual(40);
    expect(out.replace(/\s+/g, " ")).toContain("because it keeps going.");
  });

  it("separates the subject from a body that touched it", () => {
    expect(reformatCommitMessage("subject\nbody")).toBe("subject\n\nbody");
  });

  it("leaves list items and trailers alone", () => {
    const out = reformatCommitMessage("s\n\n- one very long list item that should not be reflowed at all because lists keep their shape\nSigned-off-by: Someone <a@b.c>", 30);
    expect(out).toContain("- one very long list item that should not be reflowed at all because lists keep their shape");
    expect(out).toContain("Signed-off-by: Someone <a@b.c>");
  });

  it("returns an empty message for blank input", () => {
    expect(reformatCommitMessage("  \n\t\n")).toBe("");
  });
});

describe("squashMessage", () => {
  it("joins the messages in order with a blank-line gap", () => {
    expect(squashMessage(["second\n\nbody of second", "third"])).toBe(
      "second\n\nbody of second\n\n\nthird",
    );
  });

  it("drops an autosquash commit whose target is squashed with it", () => {
    expect(squashMessage(["second feature", "fixup! second feature"])).toBe("second feature");
    expect(squashMessage(["second feature", "amend! second feature\n\ncorrected body"])).toBe(
      "second feature\n\n\ncorrected body",
    );
  });

  it("keeps an autosquash commit whose target is not in the selection", () => {
    expect(squashMessage(["fixup! something else"])).toBe("fixup! something else");
  });

  it("keeps a repeated message once", () => {
    expect(squashMessage(["same", "other", "same"])).toBe("same\n\n\nother");
  });
});
