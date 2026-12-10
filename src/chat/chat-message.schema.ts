import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Schema as MSchema, Types } from 'mongoose';
import { CHAT_MESSAGE_TYPES, ChatMessageType } from '../common/types/enums';

@Schema({ timestamps: true, collection: 'chat_messages' })
export class ChatMessage {
  @Prop({ type: Types.ObjectId, ref: 'Conversation', required: true, index: true })
  conversationId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User' })
  senderId?: Types.ObjectId;

  @Prop({ enum: ['seeker', 'lister', 'system'], required: true })
  senderRole!: 'seeker' | 'lister' | 'system';

  @Prop({ enum: CHAT_MESSAGE_TYPES, default: 'text' })
  type!: ChatMessageType;

  @Prop({ required: true, trim: true, maxlength: 2000 })
  body!: string;

  @Prop({ type: MSchema.Types.Mixed })
  metadata?: Record<string, unknown>;

  @Prop()
  readAt?: Date;

  createdAt!: Date;
  updatedAt!: Date;
}

export const ChatMessageSchema = SchemaFactory.createForClass(ChatMessage);
ChatMessageSchema.index({ conversationId: 1, createdAt: 1 });
