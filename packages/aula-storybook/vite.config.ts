// The Vite configuration of the Storybook: Tailwind CSS, so that the app's stylesheet
// (aula-player/src/app.css) builds as it does in the app (aula-player/vite.ts).
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [tailwindcss()] });
