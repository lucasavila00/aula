// The Vite configuration of the Storybook: Tailwind CSS, so that the app's stylesheet
// (aula-app/src/app.css) builds as it does in the app (aula-app/vite.ts).
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [tailwindcss()] });
