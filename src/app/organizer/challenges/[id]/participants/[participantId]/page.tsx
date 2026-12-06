import ParticipantDetail from "@/components/participant-detail";

export default async function OrganizerParticipantPage({
  params,
}: {
  params: Promise<{ id: string; participantId: string }>;
}) {
  const { id, participantId } = await params;
  return <ParticipantDetail challengeId={id} participantId={participantId} />;
}
