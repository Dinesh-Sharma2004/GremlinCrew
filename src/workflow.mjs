export async function defineCrew(model, name = 'Crew') {
  const { defineWorkflow, inputStep, agentStep, outputStep } = await import('@future-agi/omega-core');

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

  return defineWorkflow({ id: 'gremlincrew', name, steps });
}

export async function conduct({ model, checkpoint, onEvent, journalFile, id }) {
  const { AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, FileOmegaDurableTaskJournalStore } =
    await import('@future-agi/omega-core');
  const { workflow, agents } = await defineCrew(model);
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
