import { Suspense } from "react";
import { Builder } from "@/components/Builder";

async function ProjectBuilder({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Builder key={id} id={id} />;
}

export default function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<div className="min-h-screen" />}>
      <ProjectBuilder params={params} />
    </Suspense>
  );
}
