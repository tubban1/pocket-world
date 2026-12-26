/**
 * Work that was carried out twice: one step of a story committed twice, or the same person doing the same thing again
 * within five seconds (autopilots and neighbours think about once a minute). Notices may repeat on purpose: people are announced again when
 * their story ends, and a neighbour may say a line again later.
 */
export const REPEATS = `SELECT 'story step' AS what, entity_id AS who FROM pw.event_log WHERE type='event_changed' GROUP BY world_id, entity_id, version, owner_id HAVING count(*) > 1
  UNION ALL SELECT 'scene', a.entity_id FROM pw.event_log a JOIN pw.event_log b ON b.world_id=a.world_id AND b.type=a.type AND b.entity_id=a.entity_id AND b.payload=a.payload AND b.seq > a.seq AND b.occurred_at BETWEEN a.occurred_at - interval '5 seconds' AND a.occurred_at + interval '5 seconds' WHERE a.type='scene_played'
  UNION ALL SELECT 'diary', a.character_id FROM pw.memories a JOIN pw.memories b ON b.character_id=a.character_id AND b.kind=a.kind AND b.params=a.params AND b.event_id IS NOT DISTINCT FROM a.event_id AND b.id > a.id AND b.occurred_at BETWEEN a.occurred_at - interval '5 seconds' AND a.occurred_at + interval '5 seconds'`;
