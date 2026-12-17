// Decode and redraw locally so no original file, EXIF or location data leaves the device.
export async function screenshot(file: File, calendar = false) {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type) || file.size > 16000000) throw Error()
  const img = new Image()
  img.src = URL.createObjectURL(file)
  try {
    await img.decode()
    const canvas = document.createElement('canvas')
    for (const size of calendar ? [2200, 1800, 1400, 950] : [1400, 1150, 950, 720]) {
      const ratio = Math.min(1, size / Math.max(img.naturalWidth, img.naturalHeight))
      canvas.width = Math.max(1, Math.round(img.naturalWidth * ratio))
      canvas.height = Math.max(1, Math.round(img.naturalHeight * ratio))
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      const data = canvas.toDataURL('image/jpeg', 0.8)
      if (data.length <= (calendar ? 1800000 : 255000)) return data
    }
    throw Error()
  } finally {
    URL.revokeObjectURL(img.src)
  }
}
