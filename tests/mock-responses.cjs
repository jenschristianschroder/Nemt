// Preload in an isolated local test server only. Never uses a real OpenAI credential.
if (process.env.OPENAI_API_KEY !== 'nemt-test') throw Error('Start only with the test key')
const original = global.fetch
global.fetch = async (url, options) => {
  if (String(url) === 'https://chatgpt.com/oauth/client.json') {
    return Response.json({
      client_id: String(url),
      redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
      token_endpoint_auth_methods_supported: ['none'],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    })
  }
  if (String(url) === 'https://api.openai.com/v1/audio/transcriptions') {
    if (!options.body.get('file') || options.body.get('language') !== 'da') throw Error()
    return Response.json({
      text:
        (await options.body.get('file').text()) === 'mock shopping audio'
          ? 'Tandpasta og to pakker servietter'
          : 'Mor spiller tennis søndag.',
    })
  }
  if (String(url) !== 'https://api.openai.com/v1/responses') return original(url, options)
  const req = JSON.parse(options.body)
  const answer = (value, annotations = []) =>
    Response.json({
      usage: { input_tokens: 100, output_tokens: 80 },
      output: [
        {
          type: 'message',
          content: [
            {
              type: 'output_text',
              text: typeof value === 'string' ? value : JSON.stringify(value),
              annotations,
            },
          ],
        },
      ],
    })
  if (req.text?.format?.name === 'indkoeb') {
    const [input] = req.input[0].content
    const photo = input.type === 'input_image'
    if (
      req.store !== false ||
      (photo
        ? !input.image_url.startsWith('data:image/jpeg;base64,/9j/')
        : input.text !== 'Tandpasta og to pakker servietter')
    )
      return Response.error()
    return answer({
      items: [
        { name: 'Tandpasta', amount: null, unit: null, uncertain: false },
        { name: 'Servietter', amount: 2, unit: 'pk.', uncertain: photo },
      ],
    })
  }
  if (req.text?.format?.name === 'varer') {
    const [image] = req.input[0].content
    if (
      req.store !== false ||
      req.input[0].content.length !== 1 ||
      image.type !== 'input_image' ||
      !image.image_url.startsWith('data:image/jpeg;base64,/9j/')
    )
      return Response.error()
    return answer({
      likely: ['Mælk', 'Æg', 'Karry', 'Røget paprika', 'Kanel', 'Tomater på dåse', 'Ris'],
      maybe: [['Yoghurt', 'Skyr']],
    })
  }
  if (req.text?.format?.name === 'familie') {
    const [message, image] = req.input[0].content
    const { days, names, text } = JSON.parse(message.text)
    if (days[6][1] !== 'Søndag' || !names.includes('Mor') || req.store !== false || (!image && !text))
      return Response.error()
    const event = {
      title: 'Tennis',
      date: days[6][0],
      end: days[6][0],
      people: ['Mor'],
      start: '17:00',
      finish: '19:00',
      dinner: 'late',
      cook: 'no',
      location: 'Hallen',
      weekly: false,
      warning: '',
    }
    return answer({
      events: [event, { ...event, title: 'Uklar aftale', people: ['Ukendt'], warning: 'Tjek navnet' }],
    })
  }
  if (req.text?.format?.schema?.properties?.insertions) {
    const { ingredients, steps } = JSON.parse(req.input)
    if (req.store !== false || !req.text.format.strict || req.tools) return Response.error()
    const added = ingredients.filter((i) => i.marker)
    if (added.length === 1 && added[0].name === 'Persille')
      return answer({
        insertions: [
          {
            after: '',
            position: steps.at(-1).slots.at(-1).position,
            text: 'Drys evt. med hakket ' + added[0].marker + '.',
          },
        ],
      })
    if (
      added.length !== 2 ||
      added[0].name !== 'Pastinak' ||
      added[0].amount !== 30 ||
      added[1].name !== 'Gulerødder' ||
      added[1].amount !== 45
    )
      return Response.error()
    return answer({
      insertions: [
        {
          after: '',
          position: steps[0].slots[0].position,
          text: 'Skræl ' + added[0].marker + ' og ' + added[1].marker + ', og skær dem i små tern.',
        },
        {
          after: '',
          position: steps[1].slots[1].position,
          text: 'Svits ' + added[0].marker + ' og ' + added[1].marker + ' i karryen.',
        },
      ],
    })
  }
  if (req.tools) {
    if (req.input !== 'https://www.facebook.com/reel/123/') return answer('Ikke tilgængelig.')
    return answer('En lignende ret med broccoli og tofu.', [
      { type: 'url_citation', title: 'Grøn mad', url: 'https://example.com/ret' },
    ])
  }
  if (Array.isArray(req.input)) {
    const [msg, image] = req.input[0].content
    const brief = JSON.parse(msg.text)
    if (
      !image?.image_url.startsWith('data:image/jpeg;base64,/9j/') ||
      !brief.required.includes('broc') ||
      brief.maxTime !== 20 ||
      !brief.question.includes('lignende ret')
    )
      return Response.error()
    return answer({
      title: 'Sprød tofu med broccoli',
      description: 'En grøn panderet med et strejf af citron.',
      time: 18,
      active: 12,
      ingredients: [
        { key: 'broc', amount: 150 },
        { key: 'tofu', amount: 120 },
        { key: 'lemon', amount: 0.25 },
      ],
      prep: ['Skyl broccoli'],
      steps: [
        { title: 'Steg tofu', body: 'Steg tofutern gyldne på en slip let-pande.', minutes: 8 },
        { title: 'Anret', body: 'Kog broccolien mør og anret med citron.', minutes: 0 },
      ],
    })
  }
  const { days } = JSON.parse(req.input)
  return answer({ ids: days.map((d) => d.options[0]), answer: 'En varieret madplan.' })
}
