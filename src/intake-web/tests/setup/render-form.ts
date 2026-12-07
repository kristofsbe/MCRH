import { experimental_AstroContainer as AstroContainer } from "astro/container";
import type { TestProject } from "vitest/node";
import ComplaintForm from "../../src/components/ComplaintForm.astro";

declare module "vitest" {
  export interface ProvidedContext {
    complaintFormMarkup: string;
  }
}

// Astro components render on the server, so the real form markup is rendered
// once here (Node) and handed to the happy-dom component tests.
export default async function setup(project: TestProject): Promise<void> {
  const container = await AstroContainer.create();
  const markup = await container.renderToString(ComplaintForm);
  // The tests call initIntakeForm themselves; drop the module script tag so
  // happy-dom does not try to load it.
  project.provide(
    "complaintFormMarkup",
    markup.replace(/<script\b[\s\S]*?<\/script>/g, ""),
  );
}
