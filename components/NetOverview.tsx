import { Overview, OvArrow, OvChip, OvItem, OvPanel, OvProblem, OvStore, OvTable, OvText } from './Overview.tsx'

// The system at a glance for the lossy-network chapter: two clients with their steps,
// the network holding the messages in flight, and the server with the counter and the
// table of request ids it has applied. A snapshot: client 2's request has been applied
// and its reply is on the way; client 1's request is still in flight.
// Requests are t1 (the client's color), replies t2 (the server's color).

export function NetOverview() {
  return (
    <Overview
      label="Two clients each send the server a request to add 1, wait for the reply, and have a timer that resends the request while they wait. The network holds the messages in flight: request 1 and reply 2. It can lose any message and delivers the rest in any order. The server holds the counter, now 1, and a table of the request ids it has applied, now {2}, which the fix adds. A marker asks what happens when a client resends."
      caption="The counter is now a service. Each client sends one request and resends it until a reply arrives. The network between them can lose messages and reorder them."
      viewBox="0 0 724 250"
      minWidth={600}
      legend={[
        { tone: 't1', text: 'requests' },
        { tone: 't2', text: 'replies' },
        { tone: 'ink', text: 'outside your control', dashed: true },
        { tone: 'bad', text: 'the question' },
      ]}
    >
      <OvPanel x={12} y={30} w={196} h={164} title="Clients 1 and 2" tone="t1" />
      <OvItem x={24} y={64} w={172} text="send the request" n={1} tone="t1" />
      <OvItem x={24} y={96} w={172} text="wait for the reply" n={2} tone="t1" />
      <OvItem x={24} y={140} w={172} h={40} text="" tone="t1">
        <text x={36} y={157} className="ov-item-text">
          a timer resends the
        </text>
        <text x={36} y={172} className="ov-item-text">
          request while it waits
        </text>
      </OvItem>

      <OvPanel x={282} y={30} w={170} h={164} title="Network" dashed />
      <OvChip x={312} y={62} w={110} h={24} text="request 1" tone="t1" mono />
      <OvChip x={312} y={94} w={110} h={24} text="reply 2" tone="t2" mono />
      <OvText x={367} y={150}>
        loses any message,
      </OvText>
      <OvText x={367} y={166}>
        delivers in any order
      </OvText>

      <OvStore x={530} y={24} w={182} h={150} title="Server" tone="t2">
        <OvTable
          x={544}
          y={68}
          cols={[
            { label: 'counter', w: 70 },
            { label: 'seen ids', w: 84 },
          ]}
          rows={[['1', '{2}']]}
        />
        <OvText x={621} y={140}>
          seen ids: added by the fix
        </OvText>
      </OvStore>

      <OvArrow from={[208, 77]} to={[282, 74]} label="send" tone="t1" labelDy={-8} />
      <OvArrow from={[452, 74]} to={[530, 80]} label="deliver" tone="t1" labelDy={-8} />
      <OvArrow from={[530, 128]} to={[452, 106]} label="reply" tone="t2" labelDy={18} />
      <OvArrow from={[282, 106]} to={[208, 109]} label="reply" tone="t2" labelDy={18} />

      <OvProblem x={258} y={226} text="What happens when a client resends?" />
    </Overview>
  )
}
