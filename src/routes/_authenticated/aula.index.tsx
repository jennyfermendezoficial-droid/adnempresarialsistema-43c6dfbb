import { createFileRoute } from "@tanstack/react-router";
import { CursosBiblioteca } from "@/components/CursosBiblioteca";

export const Route = createFileRoute("/_authenticated/aula/")({
  component: Page,
  head: () => ({
    meta: [
      { title: "Aula · ADN Empresarial" },
      { name: "description", content: "Clases grabadas para ver cuando quieras." },
    ],
  }),
});

function Page() {
  return (
    <CursosBiblioteca
      tipo="aula"
      etiqueta="aula"
      titulo="Aula"
      subtitulo="Clases grabadas para ver cuando quieras."
    />
  );
}
