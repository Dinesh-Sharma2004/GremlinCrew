export async function conduct({ model, checkpoint, onEvent, journalFile, id }) {
  const {
    AgentWorkflowRunner,
    OmegaRuntime,
    ProviderRegistry,
    FileOmegaDurableTaskJournalStore,
    defineWorkflow,
    inputStep,
    agentStep,
    outputStep,
  } = await import('@future-agi/omega-core');

  const roles = ['scout', 'gremlin', 'author', 'judge', 'reporter'];
  const agents = roles.map((id) => ({
    id,
    name: id,
    model: model.id,
    instructions: `Perform ${id}`,
    tools: [],
  }));

  const steps = [
    inputStep(),
    ...agents.map((agent, i) =>
      agentStep(agent.id, agent, { input: i ? `{{nodes.${agents[i - 1].id}.content}}` : 'Begin' }),
    ),
    outputStep('final', { inputFrom: 'nodes.reporter.content' }),
  ];

  const workflow = defineWorkflow({ id: 'gremlincrew', name: 'Crew', steps }).workflow;
  const runner = new AgentWorkflowRunner({
    runtime: new OmegaRuntime({
      providers: new ProviderRegistry().register(model),
    }),
    agents,
    journal: {
      store: new FileOmegaDurableTaskJournalStore(journalFile),
      runId: id,
    },
    onEvent,
  });

  if (checkpoint) {
    return runner.resume(workflow, { input: checkpoint.state.input }, { checkpoint });
  }

  return runner.run(workflow, { input: { id } });
}
