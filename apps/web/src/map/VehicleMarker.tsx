import type { Marker as MapMarker } from 'maplibre-gl'
import { animate, motionValue, useMotionValueEvent } from 'motion/react'
import { DateTime } from 'luxon'
import { useEffect, useRef, useState } from 'react'
import type { Ref } from 'react'
import { Marker } from 'react-map-gl/maplibre'
import { cn } from '../lib/cn.ts'
import { copy } from '../lib/copy.ts'
import { glideFrom } from './glide.ts'
import { pointAt } from '../live/path.ts'
import { placeAt } from '../live/place.ts'
import { GhostMark } from '../marks/GhostMark.tsx'
import { formatTime } from '../live/time.ts'
import { TrackedMark } from '../marks/TrackedMark.tsx'
import { UnmatchedMark } from '../marks/UnmatchedMark.tsx'
import type { GhostVehicle, ShownVehicle, TrackedVehicle } from '../live/vehicles.ts'
import { WaitingMark } from '../marks/WaitingMark.tsx'

/** What a vehicle's pin is given, whichever kind of vehicle it is of. */
interface PinProps {
  /** Whether it is the vehicle whose pin has a ring. */
  selected: boolean
  /** Whether the pin is grey. */
  stale: boolean
  /** Told the vehicle's id when its pin is tapped. */
  onVehicle: (id: string) => void
}

/**
 * A vehicle's pin on the map. A ghost bus's glides, and a tracked bus's where its departure has stop times: it
 * sits where its estimates put the bus now. Any other is on its latest fix. `ahead` is how far the backend's
 * clock is ahead of the phone's, in ms.
 */
export function VehicleMarker({ vehicle, ahead, ...shown }: PinProps & { vehicle: ShownVehicle; ahead: number }) {
  if (vehicle.kind === 'ghost' || (vehicle.kind === 'tracked' && vehicle.departure.stopTimes)) {
    return <GlidingMarker vehicle={vehicle} ahead={ahead} {...shown} />
  }
  return (
    <Marker longitude={vehicle.lng} latitude={vehicle.lat} style={{ zIndex: layerOf(vehicle, shown.selected) }}>
      <Pin vehicle={vehicle} {...shown} />
    </Marker>
  )
}

/** A tracked vehicle's pin is over a ghost bus's, that over a waiting bus's, and that over an unmatched vehicle's. */
const layerOf = ({ kind }: ShownVehicle, selected: boolean) =>
  selected ? 6 : kind === 'tracked' ? 5 : kind === 'ghost' ? 4 : kind === 'waiting' ? 3 : 2

/** A heading as the notch's style has it. */
const turned = (heading: number) => `rotate(${Math.round(heading)}deg)`

/**
 * A tracked or ghost bus's pin where its estimates put the bus now, along its line's path. It moves between
 * answers with no render, through the marker itself. A new answer sends it on from where it is, so a new fix
 * that puts the bus elsewhere corrects it in about a second. It stops while `stale`.
 */
function GlidingMarker({
  vehicle,
  ahead,
  ...shown
}: PinProps & { vehicle: TrackedVehicle | GhostVehicle; ahead: number }) {
  const { line, departure } = vehicle
  const { stale } = shown
  const marker = useRef<MapMarker>(null)
  const notch = useRef<HTMLSpanElement>(null)
  /** Where the pin is along the line's path, in metres. */
  const [place] = useState(() => motionValue(placeAt(line, departure, Date.now() + ahead)))

  useMotionValueEvent(place, 'change', (place) => {
    const point = pointAt(line, place)
    if (!point) return
    marker.current?.setLngLat([point.lng, point.lat])
    if (notch.current) notch.current.style.transform = turned(point.heading)
  })

  useEffect(() => {
    if (stale) return
    const { places, times, duration } = glideFrom(line, departure, place.get(), Date.now() + ahead)
    const glide = animate(place, places, { times, duration, ease: 'linear' })
    return () => glide.stop()
  }, [place, line, departure, ahead, stale])

  // The marker is put where its props say whenever it is rendered, so they say where the pin is.
  const point = pointAt(line, place.get())
  const { lng, lat } = point ?? vehicle
  return (
    <Marker ref={marker} longitude={lng} latitude={lat} style={{ zIndex: layerOf(vehicle, shown.selected) }}>
      <Pin vehicle={vehicle} heading={point?.heading} notch={notch} {...shown} />
    </Marker>
  )
}

/**
 * A vehicle's pin: the finger-sized button, around its mark. A tracked bus's has a notch for its heading, which
 * is `heading` where the pin isn't where the vehicle is given. A ghost bus's has none.
 */
function Pin({
  vehicle,
  heading,
  notch,
  selected,
  stale,
  onVehicle,
}: PinProps & { vehicle: ShownVehicle; heading?: number; notch?: Ref<HTMLSpanElement> }) {
  const tracked = vehicle.kind === 'tracked'
  const waiting = vehicle.kind === 'waiting'
  const ring = selected && 'shadow-[0_0_0_3px_var(--color-accent),0_2px_6px_rgb(0_0_0/0.35)]'
  return (
    <button
      type="button"
      aria-label={
        tracked
          ? copy.tracked.pin(vehicle.section.name, vehicle.plate)
          : vehicle.kind === 'ghost'
            ? copy.ghost.pin(vehicle.section.name, formatTime(DateTime.fromISO(vehicle.departure.time)))
            : waiting
              ? copy.waiting.pin(vehicle.section.name, vehicle.plate)
              : copy.unmatched.pin(vehicle.plate)
      }
      aria-current={selected || undefined}
      data-stale={stale}
      onClick={() => onVehicle(vehicle.id)}
      className="grid size-[42px] place-items-center data-[stale=true]:opacity-50 data-[stale=true]:grayscale"
    >
      {tracked ? (
        <span className="relative block size-[30px]">
          {/* The notch turns about the pin's middle, and the pin's body covers its foot. Its dark edge
              is the same all round, so that it doesn't turn with the notch. */}
          <span
            ref={notch}
            className="absolute top-[-7px] left-1/2 -ml-1.5 size-0 origin-[6px_22px] border-x-[6px] border-b-8 border-x-transparent border-b-surface drop-shadow-[0_0_1.5px_rgb(0_0_0/0.7)]"
            style={{ transform: turned(heading ?? vehicle.heading) }}
          />
          <TrackedMark
            color={vehicle.section.color}
            className={cn('absolute inset-0 border-[3px] shadow-[0_2px_6px_rgb(0_0_0/0.35)]', ring)}
          />
        </span>
      ) : vehicle.kind === 'ghost' ? (
        <GhostMark
          color={vehicle.section.color}
          className={cn('size-[30px] border-[3px] shadow-[0_2px_6px_rgb(0_0_0/0.35)]', ring)}
        />
      ) : waiting ? (
        <WaitingMark className={cn('size-[30px] border-[3px] shadow-[0_2px_6px_rgb(0_0_0/0.35)]', ring)} />
      ) : (
        <UnmatchedMark className={cn('size-[30px] border-[3px] text-sm', ring)} />
      )}
    </button>
  )
}
