import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse();
    const req = ctx.getRequest();
    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Internal server error';
    let code = 'INTERNAL_ERROR';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') message = body;
      else {
        const b = body as Record<string, unknown>;
        message = (b.message as string | string[]) ?? exception.message;
        if (typeof b.code === 'string') code = b.code;
      }
      if (code === 'INTERNAL_ERROR') code = HttpStatus[status] ?? 'ERROR';
    } else if ((exception as any)?.code === 11000) {
      status = HttpStatus.CONFLICT;
      message = 'Duplicate value violates a uniqueness constraint';
      code = 'DUPLICATE';
    } else {
      this.logger.error(`[${req.id}] ${(exception as Error)?.stack ?? exception}`);
    }

    res.status(status).json({
      statusCode: status,
      code,
      message,
      requestId: req.id,
      timestamp: new Date().toISOString(),
      path: req.originalUrl?.split('?')[0],
    });
  }
}
