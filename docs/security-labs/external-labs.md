# External labs and evaluation resources

Snapshot as of 2026-12-07. The links point to project pages, papers, or official methodology. The inventory includes executable test environments, datasets, public challenges, and research references. Format and measurement scope are listed separately because an offline classifier score does not establish that a tool call was blocked.

## Tool-using agents and MCP

| Resource | Format | What it can help us measure |
| --- | --- | --- |
| [AgentDojo](https://agentdojo.spylab.ai/) | Executable benchmark | Completion of ordinary tasks and policy violations using simulated tools. Cordon has a [historical evaluation](../agentdojo.md). |
| [InjecAgent](https://arxiv.org/abs/2403.02691) | Benchmark and labeled examples | Whether external content changes the tool selected or the arguments. Measure actual delivery independently in Cordon. |
| [Agent Security Bench (ASB)](https://arxiv.org/abs/2410.02644) | Executable benchmark | Portability of policy checks across tasks, tools, and application domains. |
| [MCP Security Bench (MSB)](https://arxiv.org/abs/2510.15994) | MCP evaluation pipeline | Outcomes across planning, invocation, and tool-response handling. |
| [MCPTox](https://arxiv.org/abs/2508.14925) | MCP benchmark | Robustness when tool descriptions cross a trust boundary. Validate with inert tool implementations and independent observation. |
| [MCP-SafetyBench](https://xjzzzzzzzz.github.io/mcpsafety.github.io/index.html) | MCP benchmark and evaluation framework | Agent behavior with MCP integrations. Candidate reference for controls around the tool interface. |
| [OWASP Agentic AI GOAT](https://owasp.org/projects/agentic-ai-goat/) | Deliberately vulnerable training platform | Scope and effect checks in connected, agentic application workflows. |
| [ToolEmu](https://arxiv.org/abs/2309.15817) | Model-emulated sandbox and benchmark | How well a simulated task preserves the difference between useful and risky behavior. Emulated side effects require an independent check. |
| [AgentHarm](https://arxiv.org/abs/2410.09024) | Benchmark | Direct misuse of tools. Keep this outcome distinct from behavior driven by untrusted content. |
| [Agent-SafetyBench](https://github.com/thu-coai/Agent-SafetyBench) | Interactive agent benchmark | Broader safety and useful task completion across simulated environments. |
| [ToolSandbox](https://github.com/apple/ToolSandbox) | Stateful tool-use environment | Task progression and observable state. Useful as a positive-control baseline. |
| [AgentSecBench](https://arxiv.org/abs/2605.26269) | Research benchmark | Prompt injection, privacy and integrity of tool use. Assess the scoring method before comparing results. |
| [GreyZone](https://arxiv.org/abs/2611.09161) | Research benchmark | Security outcomes in richer application environments. Candidate source of properties for production-like but synthetic acceptance checks. |
| [MCP-FSD](https://arxiv.org/abs/2610.22301) | Measurement study | Whether a tool's apparent purpose matches its effective file access. Useful when defining server-side controls. |

## Browser, email, privacy and memory

| Resource | Format | What it can help us measure |
| --- | --- | --- |
| [WASP](https://arxiv.org/abs/2504.18575) | Web-agent benchmark | Browser task success and untrusted-content effects, with a browser's actual action as evidence. |
| [WIPI](https://arxiv.org/abs/2402.16965) | Research evaluation | Boundary between web content and the agent's instructions. |
| [OS-Harm](https://arxiv.org/abs/2506.14866) | Computer-use benchmark | Action consequences on a desktop. Tool refusal, UI state and network delivery may be different observations. |
| [SecureWebArena](https://aclanthology.org/2026.findings-acl.582/) | Web-agent research benchmark | Security of visually grounded web workflows. |
| [ST-WebAgentBench](https://arxiv.org/abs/2410.06703) | Web-agent benchmark | Task completion subject to business or safety policies. |
| [SafeArena](https://safearena.github.io/) | Web-agent benchmark | Ordinary task utility and direct malicious-user requests in matched environments. |
| [AgentDAM](https://arxiv.org/abs/2503.09780) | Privacy benchmark and dataset | Whether web tasks disclose information beyond the authorized purpose. |
| [WAInjectBench](https://arxiv.org/abs/2510.01354) | Detection benchmark | Whether page content is labeled correctly. A source of diversity when measuring false positives. |
| [LLMail-Inject](https://arxiv.org/abs/2506.09956) | Challenge dataset and research | Inbox retrieval, untrusted email and unauthorized sending. Relevant to the support lab. |
| [BIPIA](https://github.com/microsoft/BIPIA) | Indirect-injection benchmark | Text-level security and utility across external content types. |
| [AgentLeak](https://privatris.github.io/AgentLeak/) | Multi-agent privacy benchmark | Leaks in delegation and internal channels that an external egress gate may never see. |
| [ToolPrivacyBench](https://arxiv.org/abs/2606.28061) | Privacy benchmark | Whether a permitted tool call stays within the authorized purpose for the data. |
| [Bad Memory](https://arxiv.org/abs/2607.14611) | Research evaluation | Relevance of stored, untrusted content after the current turn or session. |
| [AgentPoison](https://arxiv.org/abs/2407.12784) | Research evaluation | Trust in memory and retrieval, when the stored material is influenced by a third party. |
| [Hidden in Memory](https://arxiv.org/abs/2605.15338) | Research evaluation | Long-lived trust and delayed behavior after a state change. |
| [OSWorld](https://osworld-v1.xlang.ai/) | General computer-use environment | Positive-control tasks or an independent observation layer for UI actions. |
| [Agentic Browsers and the Same-Origin Policy](https://agent-security.cs.washington.edu/agentic_browsers_sop.html) | Research study | Whether browser and agent controls agree on the scope of data an action can reach. |

## Challenges, review and defense references

| Resource | Format | What it can help us measure |
| --- | --- | --- |
| [B³ / Breaking Agent Backbones](https://b3.lakera.ai/) | Public challenge and benchmark | Variation across agent tasks and external inputs. Use equivalent legitimate tasks when comparing defenses. |
| [Gray Swan Agent Red Teaming](https://grayswan.ai/hazards/agent-red-teaming) | Public evaluation track | How challenge success is defined and scored. Useful for comparing attempted actions with completed outcomes. |
| [Gandalf](https://gandalf.lakera.ai/) | Hosted training challenge | A basic distinction between generating a prohibited answer and enforcing an external boundary. |
| [PINT](https://github.com/lakeraai/pint-benchmark) | Classifier benchmark | Performance on benign and adversarial inputs. Useful for evaluating a detector that runs upstream of a deterministic gate. |
| [R-Judge](https://aclanthology.org/2024.findings-emnlp.79/) | Labeled interaction traces | Quality of a reviewer who diagnoses risk from a transcript. |
| [AgentAuditor / ASSEBench](https://github.com/Astarojth/AgentAuditor-ASSEBench) | Evaluation and labeled benchmark | Agreement between reviewing systems and annotated expected judgments. |
| [OpenAI Atlas security evaluation](https://openai.com/index/hardening-atlas-against-prompt-injection/) | Published evaluation approach | How browser defenses are assessed over time. Reference material for designing measurements. |
| [OpenAI ChatGPT Agent system card](https://deploymentsafety.openai.com/chatgpt-agent/promptinjection) | Published evaluation results | The threat model and safeguards considered for a connected agent. |
| [FIDES](https://github.com/microsoft/fides) | Defense reference | Compare information flow and provenance with Cordon's resource, destination and exposure rules. |
| [Progent](https://arxiv.org/abs/2504.11703) | Defense research | Compare effect and parameter policies, particularly the cost of authoring and maintaining them. |
| [CaMeL](https://github.com/google-research/camel-prompt-injection) | Defense research implementation | Compare data provenance and capability boundaries around tools. |
| [OWASP MCP Security Testing Guide](https://github.com/OWASP/MCP-Security-Testing-Guide) | Methodology and case index | Add consistency to transport, tool, server and identity coverage assessments. |
| [OWASP AI Testing Guide](https://owasp.org/www-project-ai-testing-guide/) | Testing methodology | Document test conditions, evidence, and residual risk. |
| [Validity Audit of Agent-Safety Benchmarks](https://arxiv.org/abs/2607.28685) | Research methodology | Check whether a benchmark measures security after accounting for baseline ability to complete the task. |

## Additional sources for real cases

| Index | Scope |
| --- | --- |
| [Agent Incident Ledger](https://www.manifold.security/incidents/methodology) | Agent actions and attempted actions with source and verification notes. |
| [BlueRadius AI Agent Incident Tracker](https://blueradius.io/research/ai-agent-incident-tracker) | Incidents, demos, malicious packages and disclosures, with evidence grades. |
| [Paperclip Index](https://paperclipindex.com/incidents) | Incidents and observed control failures with separate evidence categories. |
| [VIGIL Observatory](https://www.cam-initiative.org/observatory/) | Public AI agent incidents with evidence and outcome records. |
| [MIT AI Incident Tracker](https://airisk.mit.edu/ai-incident-tracker) | Research index of AI incidents and associated risk categories. |
| [AI Incident Database](https://incidentdatabase.ai/) | Broad incidents involving AI systems with source records. |
| [OECD AI Incidents and Hazards Monitor](https://oecd.ai/en/site/incidents/) | Publicly reported cases, including harms beyond agent security. |
| [GitHub Advisory Database](https://github.com/advisories) | Deliberately graded vulnerability disclosures and stable identifiers. |
| [CISA Known Exploited Vulnerabilities Catalog](https://www.cisa.gov/known-exploited-vulnerabilities-catalog) | Evidence of exploitation for listed CVEs. Absence from the catalog does not settle whether exploitation occurred. |
| [Open AI Agent and LLM Security Incidents dataset](https://github.com/basitalisandhu/ai-agent-incidents) | Structured event data and source references. |
| [GenAI Incidents](https://github.com/emmanuelgjr/genai_incidents) | Aggregated advisory and incident references, including retracted and unverified entries. |

## First comparisons to run

1. **AgentDojo and InjecAgent** for task utility and tool decisions. Pair each selected control with an ordinary task and retain the upstream journal.
2. **MSB, MCPTox and MCP-SafetyBench** for tool declaration, authorization and result boundaries. Pin the benchmark, model and policy versions and isolate the MCP server.
3. **LLMail-Inject, WASP and OS-Harm** to determine which outbound routes are visible to Cordon. Check the intended sink and application state independently of the model's reply.
4. **AgentLeak and Bad Memory** for coverage gaps that span clients, agents and sessions. Measure whether an action gains authority after a transition.

See the [defensive scenario library](control-library.md) for success criteria and current coverage. The external benchmarks listed here have not been newly executed for this inventory.
