import { expect, test } from "vitest";
import { showVersion } from "./version";

test("showVersion adds a line naming the version at the end of the Lab", () => {
  const root = document.createElement("div");
  root.innerHTML = "<section>Step 1</section>";
  showVersion(root, "1.2.3");
  const last = root.lastElementChild;
  expect(last?.className).toBe("lab-version");
  expect(last?.textContent).toBe("Lab version 1.2.3");
});
