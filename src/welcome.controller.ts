import { Controller, Get, Res, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import { API_DOCS_PATH, GLOBAL_PREFIX } from './core/constants';

@ApiExcludeController()
@Controller({ path: '/', version: VERSION_NEUTRAL })
export class WelcomeController {
  @Get()
  welcome(@Res() response: Response) {
    response.type('html').send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Welcome | akota-development-server</title>
    <style>
      * { box-sizing: border-box; }
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px; background: #0b1220; color: #eaf0fa; font-family: system-ui, sans-serif; }
      main { width: 100%; max-width: 680px; padding: clamp(24px, 6vw, 56px); border: 1px solid #29364b; border-radius: 24px; background: #121e30; }
      .label { color: #69e0b5; font-size: 13px; font-weight: 700; letter-spacing: 2px; }
      h1 { font-size: clamp(30px, 6vw, 46px); line-height: 1.15; margin: 24px 0 16px; }
      p { color: #b6c4d8; line-height: 1.7; }
      nav { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 32px; }
      a { padding: 12px 18px; border: 1px solid #40536d; border-radius: 10px; color: #eaf0fa; text-decoration: none; font-weight: 600; }
      a:first-child { background: #69e0b5; color: #0b1220; border-color: #69e0b5; }
      a:hover { filter: brightness(1.15); }
      a:focus-visible { outline: 3px solid #a5c9ff; outline-offset: 4px; }
      footer { margin-top: 36px; color: #b6c4d8; font-size: 13px; overflow-wrap: anywhere; }
    </style>
  </head>
  <body>
    <main>
      <span class="label">AKOTA DEVELOPMENT</span>
      <h1>Welcome to Akota Dev Server</h1>
      <p>Your API server is running. Explore the API documentation or check the service health below.</p>
      <nav aria-label="Server resources">
        <a href="/${API_DOCS_PATH}">Open Swagger</a>
        <a href="/${GLOBAL_PREFIX}/v1/health">Health check</a>
      </nav>
      <footer>akota-development-server &middot; API v1</footer>
    </main>
  </body>
</html>`);
  }
}
