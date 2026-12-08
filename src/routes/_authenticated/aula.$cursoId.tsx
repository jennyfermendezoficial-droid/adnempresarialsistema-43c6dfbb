import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { CursoDetalle } from "@/components/CursoDetalle";

export const Route = createFileRoute("/_authenticated/aula/$cursoId")({ component: Page });

function Page() {
  const { cursoId } = Route.useParams();
  const navigate = useNavigate();
  return (
    <CursoDetalle
      cursoId={cursoId}
      volver
      volverLabel="Volver al aula"
      onVolver={() => navigate({ to: "/aula" })}
    />
  );
}
