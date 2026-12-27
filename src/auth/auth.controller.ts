import { Controller, Post, Body, HttpCode, HttpStatus } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { RateLimit } from '../common/rate-limit.guard.js';
import { AuthService } from './auth.service.js';
import { SignupDto } from './dto/signup.dto.js';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('signup')
  @ApiOperation({ summary: 'Create a user account and auto-provision a USD wallet' })
  @ApiResponse({ status: 201, description: 'Account and default USD wallet created; returns JWT.' })
  @ApiResponse({ status: 400, description: 'Validation error or email already registered.' })
  async signup(@Body() signupDto: SignupDto) {
    return this.authService.signup(signupDto);
  }

  @RateLimit({ limit: 3, ttl: 60000 }) // Max three login attempts per minute
  @Post('login')
  @ApiOperation({ summary: 'Authenticate and receive a JWT access token' })
  @ApiResponse({ status: 200, description: 'Login successful; returns JWT and walletId.' })
  @ApiResponse({ status: 401, description: 'Invalid credentials or suspended account.' })
  @ApiResponse({ status: 429, description: 'Rate limit exceeded (max 3 attempts/min).' })
  @HttpCode(HttpStatus.OK)
  async login(@Body() loginDto: SignupDto) {
    return this.authService.login(loginDto);
  }
}