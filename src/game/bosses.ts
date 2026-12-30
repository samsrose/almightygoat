import type {
  ActorState,
  BossEntity,
  BossKind,
  MobEntity,
  PlaneId,
  ProjectileEntity,
} from './types'
import type { MultiPlaneWorld } from './world'

export function createInitialBosses(world: MultiPlaneWorld): BossEntity[] {
  const lm = world.generated.landmarks
  const make = (
    kind: BossKind,
    name: string,
    plane: PlaneId,
    tx: number,
    ty: number,
    hp: number,
    segmentCount = 0,
  ): BossEntity => {
    const x = tx * 16 + 8
    const y = ty * 16 + 8
    const segments = Array.from({ length: segmentCount }, (_, i) => ({
      x: x - (i + 1) * 14,
      y,
    }))
    return {
      id: `boss_${kind}`,
      kind,
      name,
      plane,
      x,
      y,
      vx: 0,
      vy: 0,
      dir: 'down',
      hp,
      maxHp: hp,
      phase: 1,
      state: 'idle',
      stateTimer: 1.5,
      attackCooldown: 1.2,
      hurtTimer: 0,
      dashTargetX: x,
      dashTargetY: y,
      segments,
      defeated: false,
      spawnX: x,
      spawnY: y,
    }
  }

  return [
    make('air_wizard', 'Arch Mage', 2, lm.airWizardSpawn.tx, lm.airWizardSpawn.ty, 220),
    make('obsidian_knight', 'Obsidian Knight', -4, lm.obsidianKnightSpawn.tx, lm.obsidianKnightSpawn.ty, 340),
    make('magma_wyrm', 'Dire Great Wolf', -5, lm.magmaWyrmSpawn.tx, lm.magmaWyrmSpawn.ty, 460, 8),
    make('frost_titan', 'Frost Titan', 0, lm.frostTitanSpawn.tx, lm.frostTitanSpawn.ty, 280),
  ]
}

export interface BossUpdateHooks {
  spawnProjectile(proj: ProjectileEntity): void
  spawnMob(mob: MobEntity): void
  damageActor(actor: ActorState, dmg: number, source: string, kbX: number, kbY: number): void
  emitParticle(plane: PlaneId, x: number, y: number, color: string, count: number): void
  onBossRoar(boss: BossEntity): void
}

let bossProjSeq = 1

export function updateBossAI(
  boss: BossEntity,
  dt: number,
  actors: ActorState[],
  hooks: BossUpdateHooks,
): void {
  if (boss.defeated) return
  if (boss.hurtTimer > 0) boss.hurtTimer = Math.max(0, boss.hurtTimer - dt)
  if (boss.attackCooldown > 0) boss.attackCooldown = Math.max(0, boss.attackCooldown - dt)

  // Phase transition by HP ratio
  const ratio = boss.hp / boss.maxHp
  const nextPhase: 1 | 2 | 3 = ratio <= 0.33 ? 3 : ratio <= 0.66 ? 2 : 1
  if (nextPhase !== boss.phase) {
    boss.phase = nextPhase
    hooks.onBossRoar(boss)
    hooks.emitParticle(boss.plane, boss.x, boss.y, '#ffe97d', 12)
  }

  // Find closest alive actor on the same plane within aggro range
  let target: ActorState | null = null
  let bestDist = 260
  for (const a of actors) {
    if (!a.alive || a.plane !== boss.plane) continue
    const d = Math.hypot(a.x - boss.x, a.y - boss.y)
    if (d < bestDist) {
      bestDist = d
      target = a
    }
  }

  if (!target) {
    // Gently return toward arena spawn
    const dx = boss.spawnX - boss.x
    const dy = boss.spawnY - boss.y
    const dist = Math.hypot(dx, dy)
    if (dist > 8) {
      boss.x += (dx / dist) * 28 * dt
      boss.y += (dy / dist) * 28 * dt
    }
    boss.state = 'idle'
    updateSegments(boss)
    return
  }

  boss.stateTimer -= dt
  const dx = target.x - boss.x
  const dy = target.y - boss.y
  const dist = Math.max(1, Math.hypot(dx, dy))
  boss.dir =
    Math.abs(dx) > Math.abs(dy)
      ? dx > 0
        ? 'right'
        : 'left'
      : dy > 0
        ? 'down'
        : 'up'

  if (boss.kind === 'air_wizard') {
    // Arch Mage: dashes around target, fires spiraling wind-spark volleys,
    // briefly staggered when struck!
    if (boss.state === 'stunned') {
      if (boss.stateTimer <= 0) {
        boss.state = 'charge'
        boss.stateTimer = 1.4
      }
    } else if (boss.state === 'volley') {
      if (boss.attackCooldown <= 0) {
        const bolts = boss.phase === 1 ? 6 : boss.phase === 2 ? 8 : 12
        const spin = boss.stateTimer * 3
        for (let i = 0; i < bolts; i++) {
          const ang = spin + (i / bolts) * Math.PI * 2
          hooks.spawnProjectile({
            id: `bp_${bossProjSeq++}`,
            kind: 'wind_spark',
            ownerId: boss.id,
            ownerTeam: 'mob',
            plane: boss.plane,
            targetPlane: boss.plane,
            x: boss.x,
            y: boss.y,
            vx: Math.cos(ang) * (95 + boss.phase * 18),
            vy: Math.sin(ang) * (95 + boss.phase * 18),
            damage: 2 + boss.phase,
            life: 2.2,
            color: '#69e8ff',
          })
        }
        boss.attackCooldown = boss.phase === 3 ? 0.55 : 0.85
      }
      if (boss.stateTimer <= 0) {
        boss.state = 'charge'
        boss.stateTimer = 1.8
        boss.dashTargetX = target.x + (dx > 0 ? -48 : 48)
        boss.dashTargetY = target.y + (dy > 0 ? -48 : 48)
      }
    } else {
      // Dash / orbit
      const speed = 64 + boss.phase * 16
      const ddx = boss.dashTargetX - boss.x
      const ddy = boss.dashTargetY - boss.y
      const dd = Math.max(1, Math.hypot(ddx, ddy))
      boss.x += (ddx / dd) * speed * dt
      boss.y += (ddy / dd) * speed * dt
      if (boss.stateTimer <= 0 || dd < 12) {
        boss.state = 'volley'
        boss.stateTimer = 2.0
      }
    }
  } else if (boss.kind === 'obsidian_knight') {
    // Armored charge, shockwave slam, and Skeleton Guard summons!
    if (boss.state === 'charge') {
      const speed = 82 + boss.phase * 18
      boss.x += (dx / dist) * speed * dt
      boss.y += (dy / dist) * speed * dt
      if (dist < 26 || boss.stateTimer <= 0) {
        boss.state = 'slam'
        boss.stateTimer = 0.7
        if (dist < 38) {
          hooks.damageActor(target, 4 + boss.phase, boss.name, (dx / dist) * 140, (dy / dist) * 140)
        }
        hooks.emitParticle(boss.plane, boss.x, boss.y, '#c454f5', 14)
      }
    } else if (boss.state === 'slam') {
      if (boss.stateTimer <= 0) {
        if (boss.phase >= 2 && boss.attackCooldown <= 0) {
          boss.state = 'summon'
          boss.stateTimer = 1.0
          boss.attackCooldown = 9
          hooks.spawnMob({
            id: `guard_${bossProjSeq++}`,
            kind: 'skeleton',
            plane: boss.plane,
            x: boss.x + 24,
            y: boss.y,
            vx: 0,
            vy: 0,
            dir: 'left',
            hp: 17,
            maxHp: 17,
            level: 1,
            hostile: true,
            hurtTimer: 0,
            attackCooldown: 1,
            aiTimer: 0.5,
            moveDirX: 0,
            moveDirY: 0,
            animFrame: 0,
          })
        } else {
          boss.state = 'charge'
          boss.stateTimer = 2.2
        }
      }
    } else {
      const speed = 34 + boss.phase * 8
      boss.x += (dx / dist) * speed * dt
      boss.y += (dy / dist) * speed * dt
      if (boss.stateTimer <= 0) {
        boss.state = 'charge'
        boss.stateTimer = 2.0
      }
    }
  } else if (boss.kind === 'magma_wyrm') {
    // Segmented pixel serpent slithering across lava pools + tunneling lava volleys!
    const speed = 72 + boss.phase * 16
    if (boss.state === 'tunnel') {
      if (dist > 34) {
        boss.x += (dx / dist) * (speed * 1.35) * dt
        boss.y += (dy / dist) * (speed * 1.35) * dt
      }
      if (boss.stateTimer <= 0 || dist <= 38) {
        boss.state = 'volley'
        boss.stateTimer = 1.8
        boss.attackCooldown = 0
        hooks.emitParticle(boss.plane, boss.x, boss.y, '#ff8e2b', 16)
      }
    } else if (boss.state === 'volley') {
      if (boss.attackCooldown <= 0) {
        const count = 5 + boss.phase * 2
        for (let i = 0; i < count; i++) {
          const ang = (i / count) * Math.PI * 2
          hooks.spawnProjectile({
            id: `bp_${bossProjSeq++}`,
            kind: 'lava_orb',
            ownerId: boss.id,
            ownerTeam: 'mob',
            plane: boss.plane,
            targetPlane: boss.plane,
            x: boss.x + Math.cos(ang) * 14,
            y: boss.y + Math.sin(ang) * 14,
            vx: Math.cos(ang) * 105,
            vy: Math.sin(ang) * 105,
            damage: 4 + boss.phase,
            life: 2.0,
            color: '#ff6c24',
          })
        }
        boss.attackCooldown = 0.9
      }
      if (boss.stateTimer <= 0) {
        boss.state = 'tunnel'
        boss.stateTimer = 2.0
      }
    } else {
      // Sinusoidal serpent weave toward target
      const perpX = -dy / dist
      const perpY = dx / dist
      const wave = Math.sin(boss.stateTimer * 5) * 0.55
      if (dist > 36) {
        boss.x += ((dx / dist) + perpX * wave) * speed * dt
        boss.y += ((dy / dist) + perpY * wave) * speed * dt
      }
      if (boss.stateTimer <= 0) {
        boss.state = 'tunnel'
        boss.stateTimer = 1.6
      }
    }
  } else {
    // Frost Titan (Mountain Co-op World Boss): frost shard fans + stomp slam
    const speed = 42 + boss.phase * 10
    if (dist > 36) {
      boss.x += (dx / dist) * speed * dt
      boss.y += (dy / dist) * speed * dt
    }
    if (boss.attackCooldown <= 0) {
      const baseAng = Math.atan2(dy, dx)
      const spread = boss.phase === 1 ? 3 : 5
      for (let i = 0; i < spread; i++) {
        const ang = baseAng + (i - (spread - 1) / 2) * 0.25
        hooks.spawnProjectile({
          id: `bp_${bossProjSeq++}`,
          kind: 'frost_shard',
          ownerId: boss.id,
          ownerTeam: 'mob',
          plane: boss.plane,
          targetPlane: boss.plane,
          x: boss.x + Math.cos(ang) * 14,
          y: boss.y + Math.sin(ang) * 14,
          vx: Math.cos(ang) * 115,
          vy: Math.sin(ang) * 115,
          damage: 3 + boss.phase,
          life: 1.9,
          color: '#7ce8ff',
        })
      }
      boss.attackCooldown = boss.phase === 3 ? 1.1 : 1.7
    }
    if (dist < 40 && boss.stateTimer <= 0) {
      hooks.damageActor(target, 4 + boss.phase, boss.name, (dx / dist) * 120, (dy / dist) * 120)
      boss.stateTimer = 1.4
    }
  }

  // Contact damage if colliding with body
  if (dist < 22 && boss.state !== 'stunned' && boss.hurtTimer <= 0) {
    hooks.damageActor(target, 2 + boss.phase, boss.name, (dx / dist) * 100, (dy / dist) * 100)
  }

  updateSegments(boss)
}

function updateSegments(boss: BossEntity): void {
  if (boss.segments.length === 0) return
  let prevX = boss.x
  let prevY = boss.y
  const spacing = 13
  for (const seg of boss.segments) {
    const dx = prevX - seg.x
    const dy = prevY - seg.y
    const dist = Math.hypot(dx, dy)
    if (dist > spacing) {
      seg.x = prevX - (dx / dist) * spacing
      seg.y = prevY - (dy / dist) * spacing
    }
    prevX = seg.x
    prevY = seg.y
  }
}

export function getBossDrops(kind: BossKind): Array<{ id: string; count: number }> {
  switch (kind) {
    case 'air_wizard':
      return [
        { id: 'thunder_crystal', count: 2 },
        { id: 'gem', count: 2 },
        { id: 'potion_speed', count: 1 },
      ]
    case 'obsidian_knight':
      return [
        { id: 'obsidian_heart', count: 1 },
        { id: 'obsidian_shard', count: 4 },
        { id: 'gem', count: 2 },
      ]
    case 'magma_wyrm':
      return [
        { id: 'starsteel_bar', count: 3 },
        { id: 'mythril_bar', count: 3 },
        { id: 'obsidian_heart', count: 1 },
      ]
    case 'frost_titan':
      return [
        { id: 'gem', count: 2 },
        { id: 'thunder_crystal', count: 1 },
        { id: 'potion_strength', count: 1 },
      ]
  }
}
