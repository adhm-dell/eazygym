import {
  Controller,
  Get,
  Post,
  Param,
  Query,
  Body,
  UseGuards,
  UseInterceptors,
  UploadedFile,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiTags, ApiOperation, ApiBearerAuth } from "@nestjs/swagger";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { GymContextGuard } from "../../common/guards/gym-context.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import {
  StartChatConversationSchema,
  SendChatMessageSchema,
  type StartChatConversationDto,
  type SendChatMessageDto,
} from "@gym/contracts";
import { ChatService } from "./chat.service";

@ApiTags("Chat")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, GymContextGuard)
@Controller("chat")
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Get("conversations")
  @Roles("COACH", "MEMBER")
  @ApiOperation({ summary: "List conversations and eligible contacts with unread counts" })
  async listConversations(@CurrentUser() user: any) {
    return this.chatService.listConversations({
      id: user.sub,
      role: user.role,
      gymId: user.gymId,
    });
  }

  @Post("conversations")
  @Roles("COACH", "MEMBER")
  @ApiOperation({ summary: "Get or create a 1-to-1 conversation between coach and assigned member" })
  async startConversation(
    @CurrentUser() user: any,
    @Body(new ZodValidationPipe(StartChatConversationSchema)) body: StartChatConversationDto
  ) {
    return this.chatService.getOrCreateConversation(
      { id: user.sub, role: user.role, gymId: user.gymId },
      body
    );
  }

  @Get("conversations/:id/messages")
  @Roles("COACH", "MEMBER")
  @ApiOperation({ summary: "Fetch messages in a conversation and mark incoming messages read" })
  async getMessages(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Query("limit") limit?: string
  ) {
    return this.chatService.getMessages(
      { id: user.sub, role: user.role, gymId: user.gymId },
      id,
      limit ? parseInt(limit, 10) : 60
    );
  }

  @Post("conversations/:id/upload-image")
  @Roles("COACH", "MEMBER")
  @UseInterceptors(
    FileInterceptor("file", {
      limits: { fileSize: 5 * 1024 * 1024 },
    })
  )
  @ApiOperation({ summary: "Upload an image attachment for a chat conversation" })
  async uploadImage(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @UploadedFile() file: Express.Multer.File
  ) {
    return this.chatService.uploadImage(
      { id: user.sub, role: user.role, gymId: user.gymId },
      id,
      file
    );
  }

  @Post("conversations/:id/messages")
  @Roles("COACH", "MEMBER")
  @ApiOperation({ summary: "Send a chat message in a conversation" })
  async sendMessage(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(SendChatMessageSchema)) body: SendChatMessageDto
  ) {
    return this.chatService.sendMessage(
      { id: user.sub, role: user.role, gymId: user.gymId },
      id,
      body
    );
  }

  @Post("conversations/:id/read")
  @Roles("COACH", "MEMBER")
  @ApiOperation({ summary: "Mark all incoming messages in a conversation as read" })
  async markRead(@CurrentUser() user: any, @Param("id") id: string) {
    return this.chatService.markRead(
      { id: user.sub, role: user.role, gymId: user.gymId },
      id
    );
  }
}
