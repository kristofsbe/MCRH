import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "../../src/App";
import "../../src/styles.css";
import { createCurrentUserDataverseProvider } from "./currentUserDataverse";

const root = document.getElementById("root");
if (!root) {
  throw new Error("Application root was not found.");
}

const provider = createCurrentUserDataverseProvider();

createRoot(root).render(
  <StrictMode>
    <App provider={provider} />
  </StrictMode>,
);
