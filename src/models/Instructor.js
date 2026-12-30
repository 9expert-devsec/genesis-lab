import mongoose from 'mongoose';

/**
 * Instructor — one row per instructor card on /about-us. Photos can
 * live either on Cloudinary (admin-uploaded) or in /public/Instructors
 * (seeded from local files via scripts/seed-instructors.js).
 */
const InstructorSchema = new mongoose.Schema(
  {
    // Upstream MSDB `_id` once synced. Empty for locally-seeded rows
    // (e.g. /public/Instructors entries that pre-date MSDB ownership).
    instructor_id:   { type: String, default: '', index: true },

    name:            { type: String, required: true, trim: true },
    name_en:         { type: String, default: '', trim: true },
    title:           { type: String, default: '', trim: true },
    bio:             { type: String, default: '' },
    image_url:       { type: String, default: '' },
    image_public_id: { type: String, default: '' }, // present only for Cloudinary uploads
    // Specialties are Genesis-local — MSDB has no equivalent field.
    specialties:     { type: [String], default: [] },
    // Programs the instructor teaches (MSDB ObjectId array).
    programs:        { type: [String], default: [] },
    // Card photo crop — Genesis-local, never sent to MSDB. null = the default
    // crop. See src/lib/instructors/photoCrop.js.
    photo_scale:     { type: Number, default: null, min: 120, max: 320 },
    photo_offset_y:  { type: Number, default: null, min: -20, max: 30 },
    photo_offset_x:  { type: Number, default: null, min: -30, max: 30 },
    display_order:   { type: Number, default: 0 },
    is_active:       { type: Boolean, default: true },
    // Genesis-local, never sent to MSDB and never written by the sync or the
    // webhook. true + is_active:false = a guest instructor pickable in the
    // Masterclass course form only; every other reader filters on is_active
    // and so never sees them. See src/lib/instructors/instructorVisibility.js.
    masterclass_only: { type: Boolean, default: false },
    synced_at:       { type: Date, default: null },
  },
  { timestamps: true, collection: 'instructors' }
);

InstructorSchema.index({ is_active: 1, display_order: 1 });

export default mongoose.models.Instructor ||
  mongoose.model('Instructor', InstructorSchema);
