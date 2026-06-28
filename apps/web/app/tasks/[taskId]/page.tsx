export default function TaskPage({ params }: { params: { taskId: string } }) {
  return <main><h1>Task {params.taskId}</h1></main>
}
