import { customType } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { uuid, timestamp } from 'drizzle-orm/pg-core';

export type LatLng = { lat: number; lng: number };

/** Parse a PostGIS (E)WKB hex point. */
export function parseWkbPoint(hex: string): LatLng {
  const buf = Buffer.from(hex, 'hex');
  const le = buf.readUInt8(0) === 1;
  const type = le ? buf.readUInt32LE(1) : buf.readUInt32BE(1);
  let offset = 5;
  if (type & 0x20000000) offset += 4; // SRID present
  const x = le ? buf.readDoubleLE(offset) : buf.readDoubleBE(offset);
  const y = le ? buf.readDoubleLE(offset + 8) : buf.readDoubleBE(offset + 8);
  return { lat: y, lng: x };
}

/** geography(Point, 4326). Write {lat,lng}; reads back as {lat,lng}. */
export const geographyPoint = customType<{ data: LatLng; driverData: string }>({
  dataType: () => 'geography(Point,4326)',
  toDriver: (v) => sql`ST_SetSRID(ST_MakePoint(${v.lng}, ${v.lat}), 4326)::geography` as unknown as string,
  fromDriver: (v) => parseWkbPoint(v),
});

/** geography(MultiPolygon, 4326). Write GeoJSON geometry; select with ST_AsGeoJSON when reading. */
export const geographyMultiPolygon = customType<{ data: object; driverData: string }>({
  dataType: () => 'geography(MultiPolygon,4326)',
  toDriver: (v) =>
    sql`ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(v)}), 4326))::geography` as unknown as string,
});

export const geographyPolygon = customType<{ data: object; driverData: string }>({
  dataType: () => 'geography(Polygon,4326)',
  toDriver: (v) => sql`ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(v)}), 4326)::geography` as unknown as string,
});

export const ltree = customType<{ data: string }>({ dataType: () => 'ltree' });
export const daterange = customType<{ data: string }>({ dataType: () => 'daterange' });

/** Primary key: UUID v7 (time-sortable) generated in the application. */
export const id = () => uuid('id').primaryKey().$defaultFn(() => uuidv7());

export const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
};
export const softDelete = { deletedAt: timestamp('deleted_at', { withTimezone: true }) };
